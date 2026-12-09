-- spatial_ref_sys ships with PostGIS and is owned by supabase_admin, so RLS
-- cannot be enabled from here (Supabase flags it as rls_disabled_in_public).
-- It holds public coordinate-system data only, but anon/authenticated were
-- granted write access through the API, which would let anyone delete SRID
-- 4326 and break distance queries. Block writes from the API roles; reads
-- stay open because PostGIS looks SRIDs up as the calling role.
create or replace function public.block_spatial_ref_sys_writes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'spatial_ref_sys is read-only' using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke all on function public.block_spatial_ref_sys_writes() from public, anon, authenticated;

-- Skipped where PostGIS isn't installed (e.g. the test database).
do $$
begin
  if to_regclass('public.spatial_ref_sys') is not null then
    drop trigger if exists spatial_ref_sys_read_only on public.spatial_ref_sys;
    create trigger spatial_ref_sys_read_only
      before insert or update or delete or truncate on public.spatial_ref_sys
      for each statement execute function public.block_spatial_ref_sys_writes();
  end if;
end;
$$;
