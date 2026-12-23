-- PostGIS reference objects are owned by supabase_admin on hosted Supabase.
-- Protect them at the API boundary until Support moves PostGIS to extensions.
-- SQL location queries continue to use PostGIS internally.
create or replace function public.guard_api_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(current_setting('request.path', true), '')
      ~* '(^|/)(spatial_ref_sys|geometry_columns|geography_columns|st_estimatedextent)/?$'
  then
    raise exception using errcode = '42501',
      message = 'PostGIS reference objects are unavailable through the API';
  end if;
end;
$$;

grant execute on function public.guard_api_request() to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.guard_api_request';
    notify pgrst, 'reload config';
  end if;
end $$;
notify pgrst, 'reload schema';
