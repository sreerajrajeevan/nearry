-- Offers can be redeemed at the venue without reserving a booking slot.
alter table public.offers add column walk_in boolean not null default false;
alter table public.offers add column price_per_year boolean not null default false;
alter table public.offers add constraint walk_in_offer_quantity
  check (not walk_in or max_redemptions is null or (max_redemptions between 1 and 10000 and max_redemptions >= redemptions));
alter table public.offers add constraint walk_in_annual_price
  check (not price_per_year or (walk_in and price_cents is not null));
grant insert (walk_in, max_redemptions, price_per_year) on public.offers to authenticated;

create or replace function build_offer_slots() returns trigger as $$
begin
 if tg_op='UPDATE' and new.walk_in is distinct from old.walk_in and old.status <> 'draft' then
   raise exception 'offer type can only change on drafts';
 end if;
 if tg_op='UPDATE' and row(new.starts_at,new.ends_at,new.slot_capacity,new.slot_minutes,new.walk_in) is not distinct from
   row(old.starts_at,old.ends_at,old.slot_capacity,old.slot_minutes,old.walk_in) then return new; end if;
 if tg_op='UPDATE' then
   if exists(select 1 from bookings where offer_id=new.id) then raise exception 'cannot reschedule an offer with bookings'; end if;
   delete from offer_slots where offer_id=new.id;
 end if;
 if new.walk_in then return new; end if;
 insert into offer_slots(offer_id,starts_at,ends_at,capacity)
 select new.id,t,t+make_interval(mins=>new.slot_minutes),new.slot_capacity
 from generate_series(new.starts_at,new.ends_at-make_interval(mins=>new.slot_minutes),make_interval(mins=>new.slot_minutes)) t;
 return new;
end;
$$ language plpgsql security definer set search_path=public;

create or replace function update_offer(p_offer_id uuid, p_patch jsonb) returns jsonb as $$
declare o offers; p profiles;
begin
 if auth.uid() is null then raise exception 'not authenticated'; end if;
 if p_patch is null or jsonb_typeof(p_patch)<>'object' then raise exception 'invalid offer patch'; end if;
 if exists(select 1 from jsonb_object_keys(p_patch) k where k not in
  ('title','description','discount_pct','price_cents','starts_at','ends_at','venue_id','slot_capacity','slot_minutes','resource_key','status','cover_photo_url','is_spotlight','auto_confirm','walk_in','max_redemptions','price_per_year')) then raise exception 'protected offer field'; end if;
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
 max_redemptions=case when p_patch?'max_redemptions' then (p_patch->>'max_redemptions')::int else max_redemptions end,
 price_per_year=case when p_patch?'price_per_year' then (p_patch->>'price_per_year')::boolean else price_per_year end,
 walk_in=case when p_patch?'walk_in' then (p_patch->>'walk_in')::boolean else walk_in end,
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

create or replace function guard_offer_publish() returns trigger as $$
declare p profiles; dup text;
begin
 if tg_op='UPDATE' and new.business_id is distinct from old.business_id then raise exception 'offer ownership cannot change'; end if;
 -- Legacy malformed windows must still be cancellable without rewriting history.
 if tg_op='UPDATE' and new.status in ('ended','cancelled') and
  row(new.title,new.description,new.discount_pct,new.price_cents,new.starts_at,new.ends_at,new.slot_capacity,new.slot_minutes,new.resource_key,new.venue_id) is not distinct from
  row(old.title,old.description,old.discount_pct,old.price_cents,old.starts_at,old.ends_at,old.slot_capacity,old.slot_minutes,old.resource_key,old.venue_id) then return new; end if;
 if tg_op='UPDATE' and old.venue_id is null and new.venue_id is not null
   and current_setting('role',true) not in ('authenticated','anon')
   and (to_jsonb(new)-'venue_id') is not distinct from (to_jsonb(old)-'venue_id')
   and exists(select 1 from venues where id=new.venue_id and business_id=new.business_id and verified_at is not null)
 then return new; end if;
 if new.ends_at<=new.starts_at or new.ends_at-new.starts_at<make_interval(mins=>new.slot_minutes)
   or new.slot_capacity not between 1 and 500 or new.ends_at-new.starts_at>interval '31 days'
   or char_length(btrim(new.title)) not between 4 and 80
   or char_length(btrim(new.description)) not between 10 and 1000 then raise exception 'invalid offer details or booking window'; end if;
 select * into p from profiles where id=new.business_id for update;
 if p.account_type is distinct from 'business' or not p.onboarding_completed then raise exception 'business onboarding required'; end if;
 if new.venue_id is null then
   select id into new.venue_id from venues where business_id=new.business_id order by verified_at desc nulls last,created_at,id limit 1;
 end if;
 if new.venue_id is not null and not exists(select 1 from venues where id=new.venue_id and business_id=new.business_id) then
   raise exception 'choose a venue associated with your business';
 end if;
 if new.status='live' and p.verification_status is distinct from 'verified' then raise exception 'only verified businesses can publish'; end if;
 if new.status='live' and new.venue_id is null then raise exception 'Submit your business venue for verification before publishing.'; end if;
 if tg_op='INSERT' and not new.walk_in and new.starts_at<=now() then raise exception 'offer starts must be in the future'; end if;
 if tg_op='UPDATE' then
   if old.status in ('ended','cancelled') and new.status is distinct from old.status then raise exception 'ended offers cannot reopen'; end if;
   if old.status='live' and new.status='draft' then raise exception 'a live offer must be cancelled rather than returned to draft'; end if;
   if old.status='live' and row(new.starts_at,new.ends_at,new.slot_capacity,new.slot_minutes,new.resource_key,new.venue_id) is distinct from
     row(old.starts_at,old.ends_at,old.slot_capacity,old.slot_minutes,old.resource_key,old.venue_id) and not (old.venue_id is null and new.venue_id is not null
   and current_setting('role',true) not in ('authenticated','anon')
   and row(new.starts_at,new.ends_at,new.slot_capacity,new.slot_minutes,new.resource_key)
    is not distinct from row(old.starts_at,old.ends_at,old.slot_capacity,old.slot_minutes,old.resource_key))
  then raise exception 'live slot details cannot change'; end if;
 end if;
 if new.status='live' and (tg_op='INSERT' or old.status<>'live') then
   if new.ends_at<=now() then raise exception 'offer expired'; end if;
   select o.title into dup from offers o
    where o.id<>new.id and o.business_id=new.business_id and o.status='live' and o.ends_at>now()
      and lower(btrim(o.title))=lower(btrim(new.title))
      and lower(btrim(o.resource_key))=lower(btrim(new.resource_key))
      and o.starts_at<new.ends_at and o.ends_at>new.starts_at
    limit 1;
   if dup is not null then
     raise exception 'You already have a live offer called "%" at these times. Change the title or the dates.', btrim(dup);
   end if;
 end if;
 return new;
end;
$$ language plpgsql security definer set search_path=public, pg_temp;

-- Preserve the original view column order and append offer-format fields.
do $view$
declare definition text := pg_get_viewdef('public.discovery_offers'::regclass, true);
begin
 if position('p.display_name AS discovery_display_name' in definition) = 0 then
   raise exception 'Unexpected discovery_offers columns';
 end if;
 execute 'create or replace view public.discovery_offers with (security_invoker=true) as ' ||
   replace(definition, 'p.display_name AS discovery_display_name',
     'p.display_name AS discovery_display_name, o.walk_in, o.price_per_year');
end;
$view$;

create table public.walk_in_offer_claims (
  offer_id uuid not null references public.offers(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (offer_id, customer_id)
);
create index walk_in_offer_claims_customer on public.walk_in_offer_claims(customer_id);
alter table public.walk_in_offer_claims enable row level security;
revoke all on public.walk_in_offer_claims from public, anon, authenticated;
grant select on public.walk_in_offer_claims to authenticated;
create policy read_own_walk_in_claim on public.walk_in_offer_claims
  for select to authenticated using (customer_id = (select auth.uid()));

create function public.claim_walk_in_offer(p_offer_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare offer offers; owner_id uuid;
begin
 if not exists (select 1 from profiles where id=auth.uid() and account_type='personal'
   and onboarding_completed and account_active(id)) then raise exception 'Complete your personal profile to claim this offer'; end if;
 select business_id into owner_id from offers where id=p_offer_id;
 perform 1 from profiles where id=owner_id for update;
 select * into offer from offers where id=p_offer_id for update;
 if not found or not offer.walk_in or offer.max_redemptions is null or offer.status <> 'live'
   or offer.starts_at > now() or offer.ends_at <= now()
   or not content_visible('offer',offer.id) or not visible_author(offer.business_id)
   or not exists (select 1 from profiles where id=owner_id and verification_status='verified' and account_active(id))
   then raise exception 'This offer is unavailable'; end if;
 if exists(select 1 from walk_in_offer_claims where offer_id=p_offer_id and customer_id=auth.uid()) then return; end if;
 if offer.redemptions >= offer.max_redemptions then raise exception 'All spots have been claimed'; end if;
 insert into walk_in_offer_claims (offer_id,customer_id) values(p_offer_id,auth.uid());
 update offers set redemptions=redemptions+1 where id=p_offer_id;
end;
$$;
revoke all on function public.claim_walk_in_offer(uuid) from public, anon;
grant execute on function public.claim_walk_in_offer(uuid) to authenticated;

-- Customers must still be able to reopen an offer after claiming its last place.
do $discovery$
declare
 signature regprocedure := to_regprocedure('public.discover_offers(jsonb,jsonb,integer)');
 definition text;
 old_filter text := '(o.max_redemptions is null or o.redemptions<o.max_redemptions)';
begin
 if signature is null then return; end if;
 definition := pg_get_functiondef(signature);
 if position(old_filter in definition) = 0 then raise exception 'Unexpected offer availability filter'; end if;
 execute replace(definition, old_filter, '(o.walk_in or o.max_redemptions is null or o.redemptions<o.max_redemptions)');
end;
$discovery$;
