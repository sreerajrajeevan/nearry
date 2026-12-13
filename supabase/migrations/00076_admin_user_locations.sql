-- Aggregate chosen account areas for the MFA-protected admin API only.
-- These are registered accounts, not Play installs or live GPS locations.
begin;
create function public.admin_location_acquired_at(p_value text) returns timestamptz
language plpgsql stable set search_path=pg_catalog,pg_temp as $$
begin
  if p_value is null or length(p_value)>40 or p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then return null; end if;
  return p_value::timestamptz;
exception when others then return null;
end;
$$;
revoke all on function public.admin_location_acquired_at(text) from public,anon,authenticated;
grant execute on function public.admin_location_acquired_at(text) to service_role;

create function public.admin_console_user_locations() returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
 with source as (
   select account_type,created_at,onboarding_completed,
     case when account_type='business' then business_details->>'area'
       when admin_location_acquired_at(onboarding_preferences#>>'{area,acquiredAt}')
         between now()-interval '30 days' and now()
       then onboarding_preferences#>>'{area,label}' end as label
   from profiles where deletion_requested_at is null
 ), cleaned as (
   select *,nullif(left(regexp_replace(btrim(label),'\s+',' ','g'),200),'') as area
   from source
 ), grouped as (
   select lower(area) as area_key,min(area) as area,count(*)::int as users,
     count(*) filter(where account_type='personal')::int as personal,
     count(*) filter(where account_type='business')::int as business,
     count(*) filter(where onboarding_completed)::int as completed,
     count(*) filter(where created_at>=now()-interval '7 days')::int as new7,
     count(*) filter(where created_at>=now()-interval '30 days')::int as new30
   from cleaned where area is not null group by lower(area)
 ), top_areas as (
   select * from grouped order by users desc,area_key limit 100
 )
 select jsonb_build_object(
   'totalUsers',(select count(*) from cleaned),
   'locatedUsers',(select count(*) from cleaned where area is not null),
   'unknownUsers',(select count(*) from cleaned where area is null),
   'areaCount',(select count(*) from grouped),
   'rows',coalesce((select jsonb_agg(jsonb_build_object(
     'area',area,'users',users,'personal',personal,'business',business,
     'completed',completed,'new7',new7,'new30',new30)
     order by users desc,area_key) from top_areas),'[]'::jsonb),
   'generatedAt',now()
 );
$$;
revoke all on function public.admin_console_user_locations() from public,anon,authenticated;
grant execute on function public.admin_console_user_locations() to service_role;
commit;
