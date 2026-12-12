-- Auto-confirm offers and booking passes.
--
-- offers.auto_confirm: bookings for the offer are confirmed as soon as they
-- are made (no 30-minute hold). Every other limit still applies, and the
-- business can still cancel a booking.
--
-- bookings.pass_code: a random code issued when a booking becomes confirmed.
-- The customer shows it (as a QR) at the venue; the business checks it in with
-- check_in_booking, which sets bookings.checked_in_at once. Neither column can
-- be written from the app: bookings change only through these functions.

alter table offers add column if not exists auto_confirm boolean not null default false;
grant insert (auto_confirm) on offers to authenticated;

alter table bookings add column if not exists pass_code text;
alter table bookings add column if not exists checked_in_at timestamptz;
create unique index if not exists bookings_pass_code_key on bookings(pass_code);

-- "NR-" + 6 characters without look-alikes (no I, L, O, 0, 1).
create or replace function new_booking_pass_code() returns text as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  hex text;
  code text;
begin
  loop
    hex := replace(gen_random_uuid()::text, '-', '');
    code := 'NR-';
    for i in 0..5 loop
      code := code || substr(alphabet,
        1 + (('x' || substr(hex, 1 + i * 2, 2))::bit(8)::int % length(alphabet)), 1);
    end loop;
    exit when not exists (select 1 from bookings where pass_code = code);
  end loop;
  return code;
end;
$$ language plpgsql volatile set search_path = public, pg_temp;

revoke all on function new_booking_pass_code() from public, anon, authenticated;

create or replace function issue_booking_pass() returns trigger as $$
begin
  if new.status = 'confirmed' and new.pass_code is null then
    new.pass_code := new_booking_pass_code();
  end if;
  return new;
end;
$$ language plpgsql set search_path = public, pg_temp;

revoke all on function issue_booking_pass() from public, anon, authenticated;

drop trigger if exists issue_booking_pass on bookings;
create trigger issue_booking_pass before insert or update of status on bookings
  for each row execute function issue_booking_pass();

-- Confirmed bookings made before passes existed get one too.
update bookings set pass_code = new_booking_pass_code()
  where status = 'confirmed' and pass_code is null;

create or replace function update_offer(p_offer_id uuid, p_patch jsonb) returns jsonb as $$
declare o offers; p profiles;
begin
 if auth.uid() is null then raise exception 'not authenticated'; end if;
 if p_patch is null or jsonb_typeof(p_patch)<>'object' then raise exception 'invalid offer patch'; end if;
 if exists(select 1 from jsonb_object_keys(p_patch) k where k not in
  ('title','description','discount_pct','price_cents','starts_at','ends_at','venue_id','slot_capacity','slot_minutes','resource_key','status','cover_photo_url','is_spotlight','auto_confirm')) then raise exception 'protected offer field'; end if;
 select * into p from profiles where id=auth.uid() for update;
 select * into o from offers where id=p_offer_id and business_id=auth.uid() for update;
 if not found then raise exception 'offer not found or not yours'; end if;
 update offers set
 title=case when p_patch?'title' then btrim(p_patch->>'title') else title end,
 description=case when p_patch?'description' then btrim(p_patch->>'description') else description end,
 discount_pct=case when p_patch?'discount_pct' then (p_patch->>'discount_pct')::int else discount_pct end,
 price_cents=case when p_patch?'price_cents' then (p_patch->>'price_cents')::int else price_cents end,
 starts_at=case when p_patch?'starts_at' then (p_patch->>'starts_at')::timestamptz else starts_at end,
 ends_at=case when p_patch?'ends_at' then (p_patch->>'ends_at')::timestamptz else ends_at end,
 venue_id=case when p_patch?'venue_id' then (p_patch->>'venue_id')::uuid else venue_id end,
 slot_capacity=case when p_patch?'slot_capacity' then (p_patch->>'slot_capacity')::int else slot_capacity end,
 slot_minutes=case when p_patch?'slot_minutes' then (p_patch->>'slot_minutes')::int else slot_minutes end,
 resource_key=case when p_patch?'resource_key' then btrim(p_patch->>'resource_key') else resource_key end,
 status=case when p_patch?'status' then p_patch->>'status' else status end,
 cover_photo_url=case when p_patch?'cover_photo_url' then nullif(p_patch->>'cover_photo_url','') else cover_photo_url end,
 is_spotlight=case when p_patch?'is_spotlight' then (p_patch->>'is_spotlight')::boolean else is_spotlight end,
 auto_confirm=case when p_patch?'auto_confirm' then coalesce((p_patch->>'auto_confirm')::boolean,false) else auto_confirm end
 where id=o.id returning * into o;
 return to_jsonb(o)||jsonb_build_object('business',jsonb_build_object('display_name',coalesce(p.business_name,p.display_name)));
end;
$$ language plpgsql security definer set search_path=public;

create or replace function book_offer_slot(p_slot_id uuid, p_party_size integer) returns json as $$
declare s offer_slots;o offers;bid uuid;oid uuid;taken int;booking_id uuid; existing_id uuid; existing_party int;
begin
 if auth.uid() is null then raise exception 'not authenticated'; end if;
 if p_party_size is null or p_party_size not between 1 and 4 then raise exception 'A booking can be for 1 to 4 people'; end if;
 if not exists(select 1 from profiles where id=auth.uid() and account_type='personal' and onboarding_completed) then raise exception 'personal onboarding required'; end if;
 select offer_id into oid from offer_slots where id=p_slot_id;
 select business_id into bid from offers where id=oid;
 -- Serialize every resource reservation at the business, then offer, slot, booking.
 perform 1 from profiles where id=bid for update;
 select * into o from offers where id=oid for update;
 select * into s from offer_slots where id=p_slot_id for update;
 if not found or o.status<>'live' or o.ends_at<=now() then raise exception 'offer is not live'; end if;
 if o.business_id=auth.uid() then raise exception 'cannot book your own offer'; end if;
 if s.starts_at<=now() then raise exception 'slot must be in the future'; end if;
 if s.starts_at<o.starts_at or s.ends_at>o.ends_at then raise exception 'slot outside offer window'; end if;
 if not exists(select 1 from profiles where id=bid and verification_status='verified') then raise exception 'business is not verified'; end if;
 -- Offers that name the same court or room share it.
 if offer_resource_shared(o.resource_key) and exists(select 1 from bookings b join offers other on other.id=b.offer_id join offer_slots bs on bs.id=b.slot_id
   where other.business_id=bid and lower(btrim(other.resource_key))=lower(btrim(o.resource_key)) and other.id<>o.id
     and b.status in ('pending','confirmed') and (b.status='confirmed' or b.hold_expires_at is null or b.hold_expires_at>now())
     and bs.starts_at<s.ends_at and bs.ends_at>s.starts_at) then raise exception 'resource already booked'; end if;
 select coalesce(sum(b.party_size),0) into taken from bookings b join offer_slots bs on bs.id=b.slot_id
 where b.offer_id=o.id and bs.starts_at<s.ends_at and bs.ends_at>s.starts_at and b.status in ('pending','confirmed')
   and (b.status='confirmed' or b.hold_expires_at is null or b.hold_expires_at>now());
 -- A retry after a lost response returns the same active reservation.
 select b.id,b.party_size into existing_id,existing_party from bookings b
 where b.slot_id=s.id and b.customer_id=auth.uid() and b.status in ('pending','confirmed')
 and (b.status='confirmed' or b.hold_expires_at is null or b.hold_expires_at>now())
 order by b.created_at desc,b.id desc limit 1;
 if existing_id is not null then
  if existing_party<>p_party_size then raise exception 'You already requested this slot. Manage the existing booking in Activity.'; end if;
  return json_build_object('booking_id',existing_id,'seats_left',greatest(0,s.capacity-taken));
 end if;
 -- Serialize this person's own bookings so the limits below hold under retries.
 perform 1 from profiles where id=auth.uid() for update;
 if exists(select 1 from bookings b where b.offer_id=o.id and b.customer_id=auth.uid()
   and b.status in ('pending','confirmed') and (b.status='confirmed' or b.hold_expires_at is null or b.hold_expires_at>now())
   and (b.slot at time zone 'Asia/Kolkata')::date=(s.starts_at at time zone 'Asia/Kolkata')::date) then
  raise exception 'You already have one booking for this offer on that day. Cancel it in Activity to pick another time.'; end if;
 if not o.auto_confirm and (select count(*) from bookings b where b.customer_id=auth.uid() and b.status='pending'
   and b.slot>now() and (b.hold_expires_at is null or b.hold_expires_at>now()))>=3 then
  raise exception 'You can have up to 3 requests waiting for a business to confirm. Try again once one is confirmed or cancelled.'; end if;
 if taken+p_party_size>s.capacity then raise exception 'not enough seats left for this slot'; end if;
 -- Auto-confirm offers skip the business's 30-minute confirmation hold.
 insert into bookings(offer_id,customer_id,slot_id,slot,party_size,status,hold_expires_at)
 values(o.id,auth.uid(),s.id,s.starts_at,p_party_size,
   case when o.auto_confirm then 'confirmed' else 'pending' end,
   case when o.auto_confirm then null else least(now()+interval '30 minutes',s.starts_at) end)
 returning id into booking_id;
 return json_build_object('booking_id',booking_id,'seats_left',s.capacity-taken-p_party_size,
   'status',case when o.auto_confirm then 'confirmed' else 'pending' end);
end;
$$ language plpgsql security definer set search_path=public, pg_temp;

create or replace function notify_booking() returns trigger as $$
declare
  v_title text;
  v_body text;
  v_user uuid;
  v_kind text;
  v_offer text;
  v_business text;
  v_business_id uuid;
  v_price int;
  v_when text := booking_notice_when(new.slot);
  v_people text := new.party_size || case when new.party_size = 1 then ' person' else ' people' end;
  v_confirmed text;
begin
  select o.title, o.business_id, o.price_cents, coalesce(nullif(btrim(pr.display_name), ''), 'the business')
    into v_offer, v_business_id, v_price, v_business
  from offers o left join profiles pr on pr.id = o.business_id
  where o.id = new.offer_id;

  v_confirmed := '"' || v_offer || '" at ' || v_business || ' · ' || v_when || ' · ' || v_people || '. '
    || case
         when v_price = 0 then 'It''s free.'
         when v_price > 0 and new.party_size > 1 then
           'Pay ₹' || booking_notice_rupees(v_price * new.party_size) || ' at the venue (₹'
           || booking_notice_rupees(v_price) || ' / person).'
         when v_price > 0 then 'Pay ₹' || booking_notice_rupees(v_price) || ' at the venue (per person).'
         else 'Pay at the venue.'
       end;

  if tg_op = 'INSERT' and new.status = 'confirmed' then
    -- Auto-confirmed: tell the business it's booked and the customer it's confirmed.
    insert into notifications (user_id, kind, title, body, ref_id)
    select v_business_id, 'booking', 'New booking',
           coalesce(nullif(btrim(pr.display_name), ''), 'Someone')
           || ' booked ' || v_people || ' for "' || v_offer || '" · ' || v_when
           || '. Confirmed automatically.', new.offer_id
    from profiles pr where pr.id = new.customer_id;
    v_kind := 'booking_confirmed';
    v_user := new.customer_id;
    v_title := 'Booking confirmed';
    v_body := v_confirmed;
  elsif tg_op = 'INSERT' then
    v_kind := 'booking';
    v_user := v_business_id;
    v_title := 'New booking request';
    select coalesce(nullif(btrim(pr.display_name), ''), 'Someone')
           || ' wants ' || v_people || ' for "' || v_offer || '" · ' || v_when
           || '. Waiting for you to confirm.'
      into v_body from profiles pr where pr.id = new.customer_id;
    v_body := coalesce(v_body, 'New request for "' || v_offer || '" · ' || v_when);
  elsif tg_op = 'UPDATE' and new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    v_kind := 'booking_confirmed';
    v_user := new.customer_id;
    v_title := 'Booking confirmed';
    v_body := v_confirmed;
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    v_kind := 'booking_cancelled';
    -- notify the other party, whoever cancelled
    v_user := case when new.customer_id = auth.uid() then v_business_id else new.customer_id end;
    v_title := 'Booking cancelled';
    v_body := '"' || v_offer || '" · ' || v_when || ' was cancelled.';
  else
    return new;
  end if;

  insert into notifications (user_id, kind, title, body, ref_id)
  values (v_user, v_kind, v_title, v_body, new.offer_id);
  return new;
end;
$$ language plpgsql security definer set search_path=public;

-- Business scans or types a pass. Returns what happened; only the offer's
-- business sees who the booking is for.
create or replace function check_in_booking(p_code text, p_force boolean default false) returns jsonb as $$
declare
  v_code text;
  b bookings;
  o offers;
  v_name text;
  v_ends timestamptz;
  v_details jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  v_code := regexp_replace(v_code, '^NEARRY-?PASS:', '');
  if v_code !~ '^NR-' then v_code := 'NR-' || v_code; end if;
  if v_code !~ '^NR-[A-Z0-9]{6}$' then return jsonb_build_object('result', 'not_found'); end if;

  select * into b from bookings where pass_code = v_code for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  select * into o from offers where id = b.offer_id;
  if o.business_id is distinct from auth.uid() then
    return jsonb_build_object('result', 'other_business');
  end if;

  select coalesce(nullif(btrim(display_name), ''), 'Customer') into v_name from profiles where id = b.customer_id;
  select coalesce(s.ends_at, b.slot + make_interval(mins => coalesce(o.slot_minutes, 60)))
    into v_ends from offer_slots s where s.id = b.slot_id;
  v_ends := coalesce(v_ends, b.slot + make_interval(mins => coalesce(o.slot_minutes, 60)));
  v_details := jsonb_build_object(
    'booking_id', b.id, 'code', b.pass_code, 'customer_name', v_name,
    'party_size', b.party_size, 'offer_title', o.title,
    'starts_at', b.slot, 'ends_at', v_ends, 'checked_in_at', b.checked_in_at);

  if b.status = 'cancelled' then return v_details || jsonb_build_object('result', 'cancelled'); end if;
  if b.status <> 'confirmed' then return v_details || jsonb_build_object('result', 'not_confirmed'); end if;
  if b.checked_in_at is not null then return v_details || jsonb_build_object('result', 'already'); end if;
  if not coalesce(p_force, false)
     and (now() < b.slot - interval '1 hour' or now() > v_ends) then
    return v_details || jsonb_build_object('result', 'wrong_time');
  end if;

  update bookings set checked_in_at = now() where id = b.id returning checked_in_at into b.checked_in_at;
  return v_details || jsonb_build_object('result', 'checked_in', 'checked_in_at', b.checked_in_at);
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function check_in_booking(text, boolean) from public, anon;
grant execute on function check_in_booking(text, boolean) to authenticated;

-- The business's booking list shows who has checked in.
create or replace view business_bookings with (security_invoker = true) as
 select b.id, b.offer_id, b.customer_id, b.slot, b.party_size, b.status, b.created_at,
   o.business_id, o.title as offer_title, c.display_name as customer_name,
   b.slot_id, b.hold_expires_at, b.checked_in_at
 from bookings b
   join offers o on o.id = b.offer_id
   join profiles c on c.id = b.customer_id;
