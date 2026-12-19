-- Offers can be redeemed at the venue without reserving a booking slot.
alter table public.offers add column walk_in boolean not null default false;
grant insert (walk_in) on public.offers to authenticated;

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
  ('title','description','discount_pct','price_cents','starts_at','ends_at','venue_id','slot_capacity','slot_minutes','resource_key','status','cover_photo_url','is_spotlight','auto_confirm','walk_in')) then raise exception 'protected offer field'; end if;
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

