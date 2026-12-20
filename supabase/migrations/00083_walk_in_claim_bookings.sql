-- Walk-in (gym/shared-quantity) claims go through the booking flow again:
-- claim -> pending booking -> business approves/declines -> QR pass.
-- Before 00079/00082 these offers were timed bookings, so approval,
-- notifications and passes all worked. The walk-in claim path bypassed
-- bookings entirely: no notification, nothing for the business to approve,
-- and no pass. This restores that flow without time-slot picking: the
-- booking's slot is the offer end (valid till then), quantity still comes
-- from the shared pool (max_redemptions/redemptions).

create or replace function public.claim_walk_in_offer(p_offer_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare offer offers; owner_id uuid; already_claimed boolean;
begin
 if not exists (select 1 from profiles where id=auth.uid() and account_type='personal'
   and onboarding_completed and account_active(id)) then raise exception 'Complete your personal profile to claim this offer'; end if;
 select business_id into owner_id from offers where id=p_offer_id;
 perform 1 from profiles where id=owner_id for update;
 select * into offer from offers where id=p_offer_id for update;
 if not found or not offer.walk_in or offer.status <> 'live'
   or offer.starts_at > now() or offer.ends_at <= now()
   or offer.business_id = auth.uid()
   or not content_visible('offer',offer.id) or not visible_author(offer.business_id)
   or not exists (select 1 from profiles where id=owner_id and verification_status='verified' and account_active(id))
   then raise exception 'This offer is unavailable'; end if;
 -- A retry, or a claim already waiting/confirmed, is a no-op.
 if exists(select 1 from bookings where offer_id=p_offer_id and customer_id=auth.uid()
   and status in ('pending','confirmed')) then return; end if;
 -- Use the same customer lock and pending limit as timed bookings.
 perform 1 from profiles where id=auth.uid() for update;
 if not offer.auto_confirm and (select count(*) from bookings b
   where b.customer_id=auth.uid() and b.status='pending' and b.slot>now()
     and (b.hold_expires_at is null or b.hold_expires_at>now()))>=3 then
   raise exception 'You can have up to 3 requests waiting for a business to confirm. Try again once one is confirmed or cancelled.';
 end if;
 already_claimed := exists(select 1 from walk_in_offer_claims
   where offer_id=p_offer_id and customer_id=auth.uid());
 if not already_claimed then
   if offer.max_redemptions is not null and offer.redemptions >= offer.max_redemptions
     then raise exception 'All spots have been claimed'; end if;
   insert into walk_in_offer_claims (offer_id,customer_id) values(p_offer_id,auth.uid());
   update offers set redemptions=redemptions+1 where id=p_offer_id;
 end if;
 -- Legacy claims (pre-00083) already counted against the pool; they only
 -- need the booking row so the business can approve and issue the pass.
 insert into bookings(offer_id,customer_id,slot_id,slot,party_size,status,hold_expires_at)
 values(offer.id,auth.uid(),null,offer.ends_at,1,
   case when offer.auto_confirm then 'confirmed' else 'pending' end,
   case when offer.auto_confirm then null else offer.ends_at end);
end;
$$;
revoke all on function public.claim_walk_in_offer(uuid) from public, anon;
grant execute on function public.claim_walk_in_offer(uuid) to authenticated;

-- Declining/cancelling a walk-in claim booking releases the shared place
-- and lets the customer claim again later.
create or replace function public.release_walk_in_claim() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if new.status = 'cancelled' and old.status is distinct from 'cancelled'
   and exists (select 1 from offers where id=new.offer_id and walk_in)
   and exists (select 1 from walk_in_offer_claims
     where offer_id=new.offer_id and customer_id=new.customer_id) then
   delete from walk_in_offer_claims
     where offer_id=new.offer_id and customer_id=new.customer_id;
   update offers set redemptions=greatest(0,redemptions-1) where id=new.offer_id;
 end if;
 return new;
end;
$$;
revoke all on function public.release_walk_in_claim() from public, anon, authenticated;
drop trigger if exists trg_release_walk_in_claim on bookings;
create trigger trg_release_walk_in_claim
  after update of status on bookings
  for each row execute function public.release_walk_in_claim();

-- Notification copy for walk-in claims: the booking slot is the offer end,
-- so say "valid till ..." instead of implying an appointment at that time.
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
  v_walk_in boolean;
  v_when text;
  v_people text := new.party_size || case when new.party_size = 1 then ' person' else ' people' end;
  v_confirmed text;
begin
  select o.title, o.business_id, o.price_cents, o.walk_in,
         coalesce(nullif(btrim(pr.display_name), ''), 'the business')
    into v_offer, v_business_id, v_price, v_walk_in, v_business
  from offers o left join profiles pr on pr.id = o.business_id
  where o.id = new.offer_id;

  v_when := case when v_walk_in
    then 'valid till ' || booking_notice_when(new.slot)
    else booking_notice_when(new.slot) end;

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

-- A walk-in pass is valid for the whole offer window, not just the last
-- hour before the booking slot (which is the offer end).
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
  if o.walk_in then
    v_ends := o.ends_at;
  else
    select coalesce(s.ends_at, b.slot + make_interval(mins => coalesce(o.slot_minutes, 60)))
      into v_ends from offer_slots s where s.id = b.slot_id;
    v_ends := coalesce(v_ends, b.slot + make_interval(mins => coalesce(o.slot_minutes, 60)));
  end if;
  v_details := jsonb_build_object(
    'booking_id', b.id, 'code', b.pass_code, 'customer_name', v_name,
    'party_size', b.party_size, 'offer_title', o.title,
    'starts_at', case when o.walk_in then o.starts_at else b.slot end,
    'ends_at', v_ends, 'checked_in_at', b.checked_in_at);

  if b.status = 'cancelled' then return v_details || jsonb_build_object('result', 'cancelled'); end if;
  if b.status <> 'confirmed' then return v_details || jsonb_build_object('result', 'not_confirmed'); end if;
  if b.checked_in_at is not null then return v_details || jsonb_build_object('result', 'already'); end if;
  if not coalesce(p_force, false)
     and (now() < case when o.walk_in then o.starts_at else b.slot - interval '1 hour' end
          or now() > v_ends) then
    return v_details || jsonb_build_object('result', 'wrong_time');
  end if;

  update bookings set checked_in_at = now() where id = b.id returning checked_in_at into b.checked_in_at;
  return v_details || jsonb_build_object('result', 'checked_in', 'checked_in_at', b.checked_in_at);
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function check_in_booking(text, boolean) from public, anon;
grant execute on function check_in_booking(text, boolean) to authenticated;

notify pgrst, 'reload schema';
