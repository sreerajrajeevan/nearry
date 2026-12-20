-- Gym and fitness offers use shared availability. Preserve existing live bookings.
create or replace function public.guard_gym_offer_format() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.walk_in or new.status not in ('draft', 'live') then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'live' and not old.walk_in then
    return new;
  end if;
  if exists (
    select 1 from profiles p
    where p.id = new.business_id
      and lower(btrim(p.business_details->>'category')) ~ '^(gym|fitness)( (studio|centre|center|club))?$'
  ) or exists (
    select 1 from venues v
    where v.id = new.venue_id and v.business_id = new.business_id
      and lower(btrim(v.category)) ~ '^(gym|fitness)( (studio|centre|center|club))?$'
  ) then
    raise exception 'Gym offers must use shared quantity without time slots.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_gym_offer_format() from public, anon, authenticated;
create trigger trg_guard_offer_type_gym before insert or update on public.offers
for each row execute function public.guard_gym_offer_format();
