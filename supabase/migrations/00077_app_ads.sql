-- Google ads (AdMob native ads) shown as a card between plans in Nearby and
-- between offers in All offers. Off until an owner turns them on in the admin
-- console; the app reads the switch, so no release is needed to change it.
begin;
create table app_ad_settings (
  platform text primary key check (platform in ('android', 'ios')),
  enabled boolean not null default false,
  -- AdMob native ad unit, e.g. ca-app-pub-1234567890123456/1234567890.
  native_unit_id text not null default ''
    check (native_unit_id = '' or native_unit_id ~ '^ca-app-pub-[0-9]{16}/[0-9]{10}$'),
  nearby boolean not null default true,
  offers boolean not null default true,
  every_n int not null default 7 check (every_n between 4 and 20),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  -- Ads can't be on without an ad unit to show.
  check (not enabled or native_unit_id <> '')
);
alter table app_ad_settings enable row level security;
revoke all on app_ad_settings from public, anon, authenticated;
insert into app_ad_settings (platform) values ('android'), ('ios') on conflict do nothing;

-- What the app needs. Readable before sign-in; business accounts are filtered
-- out in the app.
create function get_ad_settings(p_platform text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select jsonb_build_object('enabled', enabled, 'unitId', case when enabled then native_unit_id else '' end,
       'nearby', nearby, 'offers', offers, 'everyN', every_n)
       from app_ad_settings where platform = p_platform),
    jsonb_build_object('enabled', false, 'unitId', '', 'nearby', false, 'offers', false, 'everyN', 7))
$$;
revoke all on function get_ad_settings(text) from public;
grant execute on function get_ad_settings(text) to anon, authenticated;

-- Admin console (MFA-protected edge function, service role only).
create function admin_console_ad_settings() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'enabled', enabled,
    'unitId', native_unit_id, 'nearby', nearby, 'offers', offers, 'everyN', every_n,
    'updatedAt', updated_at) order by platform), '[]'::jsonb)
  from app_ad_settings
$$;
revoke all on function admin_console_ad_settings() from public, anon, authenticated;
grant execute on function admin_console_ad_settings() to service_role;

create function admin_console_set_ads(p_actor uuid, p_platform text, p_enabled boolean, p_unit_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_unit text := btrim(coalesce(p_unit_id, ''));
begin
  if p_platform not in ('android', 'ios') then raise exception 'Invalid platform'; end if;
  if v_unit <> '' and v_unit !~ '^ca-app-pub-[0-9]{16}/[0-9]{10}$' then
    raise exception 'Invalid ad unit ID. It looks like ca-app-pub-1234567890123456/1234567890.';
  end if;
  if p_enabled and v_unit = '' then raise exception 'Invalid: add the ad unit ID before turning ads on.'; end if;
  update app_ad_settings set enabled = p_enabled, native_unit_id = v_unit,
    updated_at = now(), updated_by = p_actor
  where platform = p_platform;
  insert into admin_console_audit (actor_id, action, target_id, note)
  values (p_actor, 'ads:' || case when p_enabled then 'on' else 'off' end, null, p_platform);
  return admin_console_ad_settings();
end;
$$;
revoke all on function admin_console_set_ads(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function admin_console_set_ads(uuid, text, boolean, text) to service_role;
commit;
