-- Spare tickets: someone who can't use their movie or event tickets posts them;
-- people nearby ask; the owner approves or declines; approved pairs can chat to
-- pay (outside Nearry) and hand the ticket over. Tables are reachable only
-- through the functions below.

create table ticket_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('movie', 'event')),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  venue_name text not null check (char_length(btrim(venue_name)) between 2 and 120),
  location_lat double precision not null check (location_lat between -90 and 90),
  location_lng double precision not null check (location_lng between -180 and 180),
  location_place_id text check (location_place_id is null or char_length(location_place_id) <= 300),
  starts_at timestamptz not null,
  quantity int not null check (quantity between 1 and 10),
  remaining int not null check (remaining between 0 and 10),
  -- Per ticket, in paise; 0 means free.
  price_cents int not null default 0 check (price_cents between 0 and 10000000),
  -- The owner confirmed the price is not more than they paid.
  at_or_below_cost boolean not null default false,
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'open' check (status in ('open', 'given', 'withdrawn')),
  created_at timestamptz not null default now(),
  check (remaining <= quantity),
  check (price_cents = 0 or at_or_below_cost)
);
create index ticket_listings_open on ticket_listings (starts_at) where status = 'open';
create index ticket_listings_owner on ticket_listings (owner_id, created_at desc);

create table ticket_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references ticket_listings(id) on delete cascade,
  requester_id uuid not null references profiles(id) on delete cascade,
  count int not null check (count between 1 and 10),
  note text not null default '' check (char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (listing_id, requester_id)
);
create index ticket_requests_requester on ticket_requests (requester_id, created_at desc);

alter table ticket_listings enable row level security;
alter table ticket_requests enable row level security;
revoke all on ticket_listings, ticket_requests from public, anon, authenticated;

-- ── Chat context ─────────────────────────────────────────
alter table conversations add column ticket_id uuid references ticket_listings(id) on delete cascade;
alter table conversations drop constraint if exists conversations_check;
alter table conversations add constraint conversations_one_context
  check (num_nonnulls(post_id, booking_id, ticket_id) = 1);
create unique index conv_ticket_unique on conversations (ticket_id, user_a, user_b)
  where ticket_id is not null;

-- ── Notifications ────────────────────────────────────────
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'join_request','request_approved','request_declined','request_full','post_cancelled',
  'booking','booking_confirmed','booking_cancelled','message','verification_approved',
  'verification_rejected','selfie_review','plan_group_message','plan_reminder','nearby_plan',
  'booking_reminder','ticket_request','ticket_approved','ticket_declined'));

create or replace function public.notification_category(p_kind text) returns text
language sql immutable set search_path=public,pg_temp as $$
  select case
    when p_kind in ('message','plan_group_message') then 'messages'
    when p_kind in ('join_request','request_approved','request_declined','request_full','post_cancelled','plan_reminder',
                    'ticket_request','ticket_approved','ticket_declined') then 'plans'
    when p_kind in ('booking','booking_confirmed','booking_cancelled','booking_reminder') then 'bookings'
    when p_kind = 'nearby_plan' then 'nearby'
  end
$$;
revoke all on function public.notification_category(text) from public, anon, authenticated;

-- ── Helpers ──────────────────────────────────────────────
create or replace function ticket_person_ok(p_user uuid) returns boolean as $$
  select exists(select 1 from profiles where id = p_user and account_type = 'personal'
    and onboarding_completed) and account_active(p_user)
$$ language sql stable security definer set search_path = public, pg_temp;

create or replace function ticket_count_label(p_count int) returns text as $$
  select p_count || case when p_count = 1 then ' ticket' else ' tickets' end
$$ language sql immutable set search_path = public, pg_temp;

create or replace function ticket_json(t ticket_listings) returns jsonb as $$
  select jsonb_build_object(
    'id', t.id, 'kind', t.kind, 'title', t.title, 'venue_name', t.venue_name,
    'lat', t.location_lat, 'lng', t.location_lng, 'place_id', t.location_place_id,
    'starts_at', t.starts_at, 'quantity', t.quantity, 'remaining', t.remaining,
    'price_cents', t.price_cents, 'note', t.note, 'status', t.status,
    'created_at', t.created_at, 'is_mine', t.owner_id = auth.uid(),
    'owner', jsonb_build_object('id', p.id, 'name', p.display_name, 'avatar_url', p.avatar_url),
    'my_request', (select jsonb_build_object('id', r.id, 'count', r.count, 'note', r.note, 'status', r.status)
                     from ticket_requests r where r.listing_id = t.id and r.requester_id = auth.uid()))
  from profiles p where p.id = t.owner_id
$$ language sql stable security definer set search_path = public, pg_temp;

-- Visible to: everyone (open, upcoming, not blocked), the owner, and anyone who asked.
create or replace function ticket_visible(t ticket_listings) returns boolean as $$
  select account_active(t.owner_id)
    and (auth.uid() is null or not users_blocked(auth.uid(), t.owner_id))
    and (t.owner_id = auth.uid()
      or (t.status = 'open' and t.starts_at > now())
      or exists(select 1 from ticket_requests r where r.listing_id = t.id and r.requester_id = auth.uid()))
$$ language sql stable security definer set search_path = public, pg_temp;

revoke all on function ticket_person_ok(uuid), ticket_count_label(int), ticket_json(ticket_listings),
  ticket_visible(ticket_listings) from public, anon, authenticated;

-- ── Posting ──────────────────────────────────────────────
create or replace function create_ticket_listing(p jsonb) returns uuid as $$
declare
  v_start timestamptz;
  v_qty int;
  v_price int;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not ticket_person_ok(auth.uid()) then raise exception 'Finish your profile before posting tickets.'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Invalid tickets'; end if;
  if coalesce(p->>'kind', '') not in ('movie', 'event') then raise exception 'Choose movie or event.'; end if;
  if char_length(btrim(coalesce(p->>'title', ''))) not between 2 and 80 then
    raise exception 'Add the movie or event name.'; end if;
  if char_length(btrim(coalesce(p->>'venue_name', ''))) not between 2 and 120 then
    raise exception 'Add where it is.'; end if;
  begin
    v_start := (p->>'starts_at')::timestamptz;
    v_qty := (p->>'quantity')::int;
    v_price := coalesce((p->>'price_cents')::int, 0);
  exception when others then
    raise exception 'Invalid tickets';
  end;
  if v_start is null or v_start <= now() + interval '10 minutes' then
    raise exception 'Pick a show time that hasn''t started yet.'; end if;
  if v_start > now() + interval '60 days' then
    raise exception 'Shows more than 60 days away can''t be posted yet.'; end if;
  if v_qty is null or v_qty not between 1 and 10 then raise exception 'You can post 1 to 10 tickets.'; end if;
  if v_price not between 0 and 10000000 then raise exception 'Enter a price up to ₹1,00,000.'; end if;
  if v_price > 0 and coalesce((p->>'at_or_below_cost')::boolean, false) is not true then
    raise exception 'Confirm the price is not more than you paid.'; end if;
  if char_length(coalesce(p->>'note', '')) > 300 then raise exception 'Keep the note under 300 characters.'; end if;
  perform 1 from profiles where id = auth.uid() for update;
  if (select count(*) from ticket_listings where owner_id = auth.uid() and status = 'open' and starts_at > now()) >= 5 then
    raise exception 'You can have up to 5 ticket posts open at a time.'; end if;
  insert into ticket_listings (owner_id, kind, title, venue_name, location_lat, location_lng, location_place_id,
    starts_at, quantity, remaining, price_cents, at_or_below_cost, note)
  values (auth.uid(), p->>'kind', btrim(p->>'title'), btrim(p->>'venue_name'),
    (p->>'lat')::double precision, (p->>'lng')::double precision,
    nullif(btrim(coalesce(p->>'place_id', '')), ''), v_start, v_qty, v_qty, v_price,
    v_price > 0, btrim(coalesce(p->>'note', '')))
  returning id into v_id;
  return v_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- ── Reading ──────────────────────────────────────────────
create or replace function list_nearby_tickets(p_lat double precision, p_lng double precision,
  p_radius_km double precision default 25) returns jsonb as $$
  select coalesce(jsonb_agg(x.j || jsonb_build_object('distance_km', round(x.d::numeric, 1)) order by x.starts_at, x.id), '[]'::jsonb)
  from (
    select ticket_json(t) j, t.starts_at, t.id,
      km_between(p_lat, p_lng, t.location_lat, t.location_lng) d
    from ticket_listings t
    where t.status = 'open' and t.starts_at > now() and account_active(t.owner_id)
      and (auth.uid() is null or not users_blocked(auth.uid(), t.owner_id))
      and p_lat between -90 and 90 and p_lng between -180 and 180
      and km_between(p_lat, p_lng, t.location_lat, t.location_lng)
          <= least(greatest(coalesce(p_radius_km, 25), 1), 100)
    order by t.starts_at, t.id
    limit 50
  ) x
$$ language sql stable security definer set search_path = public, pg_temp;

create or replace function get_ticket_listing(p_id uuid) returns jsonb as $$
  select ticket_json(t) || case when t.owner_id = auth.uid() then jsonb_build_object('requests',
    coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'requester_id', r.requester_id,
        'name', p.display_name, 'avatar_url', p.avatar_url, 'count', r.count, 'note', r.note,
        'status', r.status, 'created_at', r.created_at)
        order by (r.status = 'pending') desc, r.created_at)
      from ticket_requests r join profiles p on p.id = r.requester_id
      where r.listing_id = t.id and r.status <> 'cancelled' and account_active(r.requester_id)
        and not users_blocked(auth.uid(), r.requester_id)), '[]'::jsonb))
    else '{}'::jsonb end
  from ticket_listings t
  where t.id = p_id and auth.uid() is not null and ticket_visible(t)
$$ language sql stable security definer set search_path = public, pg_temp;

create or replace function list_my_ticket_activity() returns jsonb as $$
  select jsonb_build_object(
    'listings', coalesce((select jsonb_agg(ticket_json(t) || jsonb_build_object('pending_count',
        (select count(*) from ticket_requests r where r.listing_id = t.id and r.status = 'pending'
           and account_active(r.requester_id) and not users_blocked(auth.uid(), r.requester_id)))
        order by t.starts_at desc)
      from ticket_listings t where t.owner_id = auth.uid() and t.starts_at > now() - interval '7 days'), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(ticket_json(t) order by t.starts_at desc)
      from ticket_requests r join ticket_listings t on t.id = r.listing_id
      where r.requester_id = auth.uid() and r.status <> 'cancelled'
        and t.starts_at > now() - interval '7 days' and ticket_visible(t)), '[]'::jsonb))
  where auth.uid() is not null
$$ language sql stable security definer set search_path = public, pg_temp;

-- ── Requests ─────────────────────────────────────────────
create or replace function request_tickets(p_listing uuid, p_count int, p_note text default null) returns uuid as $$
declare
  t ticket_listings;
  r ticket_requests;
  v_name text;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not ticket_person_ok(auth.uid()) then raise exception 'Finish your profile before asking for tickets.'; end if;
  if char_length(v_note) > 200 then raise exception 'Keep the note under 200 characters.'; end if;
  perform 1 from profiles where id = auth.uid() for update;
  select * into t from ticket_listings where id = p_listing for update;
  if not found or not account_active(t.owner_id) or users_blocked(auth.uid(), t.owner_id) then
    raise exception 'These tickets are no longer available.'; end if;
  if t.owner_id = auth.uid() then raise exception 'These are your own tickets.'; end if;
  if t.status <> 'open' or t.starts_at <= now() or t.remaining = 0 then
    raise exception 'These tickets are no longer available.'; end if;
  if p_count is null or p_count < 1 or p_count > t.remaining then
    raise exception 'Only % left.', ticket_count_label(t.remaining); end if;
  select * into r from ticket_requests where listing_id = t.id and requester_id = auth.uid() for update;
  if found and r.status in ('pending', 'approved') then raise exception 'You already asked for these tickets.'; end if;
  if found and r.status = 'declined' then raise exception 'The owner already answered your request.'; end if;
  if (select count(*) from ticket_requests q join ticket_listings l on l.id = q.listing_id
      where q.requester_id = auth.uid() and q.status = 'pending' and l.starts_at > now()) >= 10 then
    raise exception 'You have 10 ticket requests waiting. Try again once some are answered.'; end if;
  if found then
    update ticket_requests set count = p_count, note = v_note, status = 'pending', created_at = now(), decided_at = null
      where id = r.id returning * into r;
  else
    insert into ticket_requests (listing_id, requester_id, count, note)
      values (t.id, auth.uid(), p_count, v_note) returning * into r;
  end if;
  select coalesce(nullif(btrim(display_name), ''), 'Someone') into v_name from profiles where id = auth.uid();
  insert into notifications (user_id, kind, title, body, ref_id)
  values (t.owner_id, 'ticket_request', 'Ticket request',
    v_name || ' wants ' || ticket_count_label(p_count) || ' for "' || t.title || '".', t.id);
  return r.id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function decide_ticket_request(p_request uuid, p_approve boolean) returns void as $$
declare
  r ticket_requests;
  t ticket_listings;
  v_owner text;
  v_left int;
  v_listing uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select listing_id into v_listing from ticket_requests where id = p_request;
  -- Lock the listing first so two approvals can't both take the last tickets.
  select * into t from ticket_listings where id = v_listing for update;
  if not found or t.owner_id <> auth.uid() then raise exception 'Request not found'; end if;
  select * into r from ticket_requests where id = p_request for update;
  if r.status <> 'pending' then raise exception 'This request was already answered.'; end if;
  select coalesce(nullif(btrim(display_name), ''), 'The owner') into v_owner from profiles where id = t.owner_id;
  if not coalesce(p_approve, false) then
    update ticket_requests set status = 'declined', decided_at = now() where id = r.id;
    insert into notifications (user_id, kind, title, body, ref_id)
    values (r.requester_id, 'ticket_declined', 'Ticket request declined',
      v_owner || ' couldn''t give you tickets for "' || t.title || '".', t.id);
    return;
  end if;
  if t.status <> 'open' or t.starts_at <= now() then raise exception 'These tickets are no longer available.'; end if;
  if not account_active(r.requester_id) or users_blocked(t.owner_id, r.requester_id) then
    raise exception 'This person can''t receive tickets.'; end if;
  if r.count > t.remaining then
    raise exception 'Only % left.', ticket_count_label(t.remaining); end if;
  v_left := t.remaining - r.count;
  update ticket_requests set status = 'approved', decided_at = now() where id = r.id;
  update ticket_listings set remaining = v_left, status = case when v_left = 0 then 'given' else 'open' end
    where id = t.id;
  insert into notifications (user_id, kind, title, body, ref_id)
  values (r.requester_id, 'ticket_approved', 'Tickets are yours',
    v_owner || ' approved ' || ticket_count_label(r.count) || ' for "' || t.title || '". Chat to '
    || case when t.price_cents > 0 then 'pay and collect them. Pay only after you receive the ticket.'
       else 'collect them.' end, t.id);
  if v_left = 0 then
    with gone as (
      update ticket_requests set status = 'declined', decided_at = now()
      where listing_id = t.id and status = 'pending' returning requester_id)
    insert into notifications (user_id, kind, title, body, ref_id)
    select requester_id, 'ticket_declined', 'Tickets are gone',
      'All tickets for "' || t.title || '" have been given away.', t.id from gone;
  end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function cancel_ticket_request(p_request uuid) returns void as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update ticket_requests set status = 'cancelled', decided_at = now()
  where id = p_request and requester_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Only a waiting request can be cancelled.'; end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function withdraw_ticket_listing(p_listing uuid) returns void as $$
declare t ticket_listings;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into t from ticket_listings where id = p_listing and owner_id = auth.uid() for update;
  if not found then raise exception 'Tickets not found'; end if;
  if t.status <> 'open' then return; end if;
  update ticket_listings set status = 'withdrawn' where id = t.id;
  with gone as (
    update ticket_requests set status = 'declined', decided_at = now()
    where listing_id = t.id and status = 'pending' returning requester_id)
  insert into notifications (user_id, kind, title, body, ref_id)
  select requester_id, 'ticket_declined', 'Tickets no longer available',
    'The owner took down the tickets for "' || t.title || '".', t.id from gone;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Owner <-> an approved requester only.
create or replace function open_ticket_chat(p_request uuid) returns uuid as $$
declare
  r ticket_requests;
  t ticket_listings;
  v_other uuid;
  v_a uuid;
  v_b uuid;
  v_conv uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into r from ticket_requests where id = p_request;
  select * into t from ticket_listings where id = r.listing_id;
  if r.id is null or r.status <> 'approved' or auth.uid() not in (r.requester_id, t.owner_id) then
    raise exception 'chat not allowed for these tickets'; end if;
  v_other := case when auth.uid() = t.owner_id then r.requester_id else t.owner_id end;
  if not account_active(auth.uid()) or not account_active(v_other) or users_blocked(auth.uid(), v_other) then
    raise exception 'chat not allowed for these tickets'; end if;
  v_a := least(auth.uid(), v_other);
  v_b := greatest(auth.uid(), v_other);
  select id into v_conv from conversations where ticket_id = t.id and user_a = v_a and user_b = v_b;
  if v_conv is null then
    begin
      insert into conversations (ticket_id, user_a, user_b) values (t.id, v_a, v_b) returning id into v_conv;
    exception when unique_violation then
      select id into v_conv from conversations where ticket_id = t.id and user_a = v_a and user_b = v_b;
    end;
  end if;
  return v_conv;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function create_ticket_listing(jsonb), list_nearby_tickets(double precision, double precision, double precision),
  get_ticket_listing(uuid), list_my_ticket_activity(), request_tickets(uuid, int, text),
  decide_ticket_request(uuid, boolean), cancel_ticket_request(uuid), withdraw_ticket_listing(uuid),
  open_ticket_chat(uuid) from public, anon;
grant execute on function create_ticket_listing(jsonb), list_nearby_tickets(double precision, double precision, double precision),
  get_ticket_listing(uuid), list_my_ticket_activity(), request_tickets(uuid, int, text),
  decide_ticket_request(uuid, boolean), cancel_ticket_request(uuid), withdraw_ticket_listing(uuid),
  open_ticket_chat(uuid) to authenticated;

-- ── Chat list and header know about ticket chats ─────────
create or replace function list_my_conversations() returns json as $$
 select coalesce(json_agg(row_to_json(t) order by t.last_at desc nulls last,t.id),'[]'::json) from (
  select c.id, p.id as other_user_id,p.display_name as other_name,
    (p.account_type='business') as other_is_business,
    case when p.account_type='business' then nullif(btrim(p.business_name),'') end as other_business_name,
    c.post_id,c.booking_id,c.ticket_id,
    coalesce(post.title,offer.title,tk.title) as context_title,last_msg.body as last_body,last_msg.created_at as last_at,
    (select count(*) from messages m where m.conversation_id=c.id and m.sender_id<>auth.uid()
      and m.created_at>greatest(coalesce(r.last_read_at,'1970-01-01'::timestamptz),coalesce(d.cleared_at,'1970-01-01'::timestamptz))) as unread_count
  from conversations c
  join profiles p on p.id=case when c.user_a=auth.uid() then c.user_b else c.user_a end
  left join posts post on post.id=c.post_id
  left join bookings b on b.id=c.booking_id
  left join offers offer on offer.id=b.offer_id
  left join ticket_listings tk on tk.id=c.ticket_id
  left join conversation_clears d on d.conversation_id=c.id and d.user_id=auth.uid()
  left join conversation_reads r on r.conversation_id=c.id and r.user_id=auth.uid()
  left join lateral (select m.body,m.created_at from messages m where m.conversation_id=c.id
    and (d.cleared_at is null or m.created_at>d.cleared_at) order by m.created_at desc,m.id desc limit 1) last_msg on true
  where auth.uid() in(c.user_a,c.user_b) and account_active(auth.uid()) and account_active(p.id)
    and not users_blocked(auth.uid(),p.id) and (d.cleared_at is null or last_msg.created_at is not null)
 ) t;
$$ language sql stable security definer set search_path=public;
revoke all on function list_my_conversations() from public,anon;
grant execute on function list_my_conversations() to authenticated;

create or replace function conversation_safety(p_conversation uuid) returns jsonb as $$
 select jsonb_build_object('userId',p.id,'name',p.display_name,
   'isBusiness',p.account_type='business',
   'businessName',case when p.account_type='business' then nullif(btrim(p.business_name),'') end,
   'kind',case when c.booking_id is not null then 'booking' when c.ticket_id is not null then 'ticket' else 'plan' end,
   'ticketId',c.ticket_id,
   'contextTitle',coalesce(post.title,offer.title,tk.title),
   'canMessage',account_active(c.user_a) and account_active(c.user_b) and not users_blocked(c.user_a,c.user_b),
   'blockedByMe',exists(select 1 from user_blocks where blocker_id=auth.uid() and blocked_id=p.id))
 from conversations c join profiles p on p.id=case when c.user_a=auth.uid() then c.user_b else c.user_a end
 left join posts post on post.id=c.post_id
 left join bookings b on b.id=c.booking_id
 left join offers offer on offer.id=b.offer_id
 left join ticket_listings tk on tk.id=c.ticket_id
 where c.id=p_conversation and auth.uid() in(c.user_a,c.user_b);
$$ language sql stable security definer set search_path=public;

-- ── Reports: a ticket post can be reported and removed ───
alter table content_reports drop constraint content_reports_target_kind_check;
alter table content_reports add constraint content_reports_target_kind_check check(target_kind in
  ('post','photo','offer','venue','user','message','conversation','plan_message','ticket'));

do $copy$begin execute replace(pg_get_functiondef('submit_content_report(text,uuid,text,text)'::regprocedure),
  'FUNCTION public.submit_content_report(', 'FUNCTION public.submit_content_report_before_tickets(');end$copy$;
create or replace function submit_content_report(p_kind text,p_target uuid,p_reason text,p_details text default '') returns uuid as $$
declare t ticket_listings; rid uuid;
begin
 if p_kind<>'ticket' then return submit_content_report_before_tickets(p_kind,p_target,p_reason,p_details);end if;
 if not account_active(auth.uid()) then raise exception 'Account unavailable';end if;
 if p_reason is null or p_reason not in ('spam','harassment','inappropriate','scam','safety','other') or char_length(coalesce(p_details,''))>1000 then raise exception 'Invalid report';end if;
 perform 1 from profiles where id=auth.uid() for update;
 select * into t from ticket_listings where id=p_target;
 if not found then raise exception 'Tickets unavailable';end if;
 if t.owner_id=auth.uid() then raise exception 'You cannot report your own tickets';end if;
 select id into rid from content_reports where reporter_id=auth.uid() and target_kind=p_kind and target_id=p_target;
 if rid is not null then return rid;end if;
 if (select count(*) from content_reports where reporter_id=auth.uid() and created_at>now()-interval '1 day')>=20 then raise exception 'Daily report limit reached';end if;
 insert into content_reports(reporter_id,subject_user_id,target_kind,target_id,reason,details,snapshot)
 values(auth.uid(),t.owner_id,p_kind,p_target,p_reason,btrim(coalesce(p_details,'')),
   'Spare tickets ('||t.kind||'): '||t.title||E'\n'||t.venue_name||' · '||t.starts_at::text||E'\n'||t.note)
 returning id into rid;
 return rid;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

do $copy$begin execute replace(pg_get_functiondef('review_content_report(uuid,text,text)'::regprocedure),
  'FUNCTION public.review_content_report(', 'FUNCTION public.review_content_report_before_tickets(');end$copy$;
create or replace function review_content_report(p_report uuid,p_action text,p_note text default '') returns void as $$
declare r content_reports;
begin
 select * into r from content_reports where id=p_report for update;
 if r.target_kind is distinct from 'ticket' or p_action is distinct from 'remove' then
   perform review_content_report_before_tickets(p_report,p_action,p_note);return;end if;
 if r.status<>'open' or char_length(coalesce(p_note,''))>1000 then raise exception 'Report unavailable';end if;
 insert into removed_content(target_kind,target_id) values('ticket',r.target_id) on conflict do nothing;
 delete from ticket_listings where id=r.target_id;
 update content_reports set status='resolved',reviewed_at=now(),review_note=btrim(coalesce(p_note,'')) where id=r.id;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

revoke all on function submit_content_report(text,uuid,text,text) from public,anon;
grant execute on function submit_content_report(text,uuid,text,text) to authenticated;
revoke all on function review_content_report(uuid,text,text) from public,anon,authenticated;
grant execute on function review_content_report(uuid,text,text) to service_role;
revoke all on function submit_content_report_before_tickets(text,uuid,text,text),
  review_content_report_before_tickets(uuid,text,text) from public,anon,authenticated;
grant execute on function submit_content_report_before_tickets(text,uuid,text,text),
  review_content_report_before_tickets(uuid,text,text) to service_role;

-- Offensive-words filter, when that migration is present.
do $$
begin
  if to_regprocedure('public.reject_blocked_terms()') is not null then
    execute 'create or replace trigger reject_blocked_terms before insert or update of title, venue_name, note
      on ticket_listings for each row execute function reject_blocked_terms(''title'', ''venue_name'', ''note'')';
    execute 'create or replace trigger reject_blocked_terms before insert or update of note
      on ticket_requests for each row execute function reject_blocked_terms(''note'')';
  end if;
end $$;
