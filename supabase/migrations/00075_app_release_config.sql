-- Emergency "update required" switch. Normal releases need nothing here: Google
-- Play's own in-app update prompt tells people about new versions. Raising
-- min_version_code blocks older builds until they update (e.g. a broken release).
-- Android compares the Play versionCode; iOS the build number.

create table app_release_config (
  platform text primary key check (platform in ('android', 'ios')),
  min_version_code int not null default 0 check (min_version_code >= 0),
  message text not null default '' check (char_length(message) <= 200),
  updated_at timestamptz not null default now()
);
alter table app_release_config enable row level security;
revoke all on app_release_config from public, anon, authenticated;
insert into app_release_config (platform) values ('android'), ('ios') on conflict do nothing;

-- Readable before sign-in, so even a signed-out old version can be stopped.
create or replace function get_app_release_config(p_platform text) returns jsonb as $$
  select coalesce(
    (select jsonb_build_object('min_version_code', min_version_code, 'message', message)
       from app_release_config where platform = p_platform),
    jsonb_build_object('min_version_code', 0, 'message', ''))
$$ language sql stable security definer set search_path = public, pg_temp;
revoke all on function get_app_release_config(text) from public;
grant execute on function get_app_release_config(text) to anon, authenticated;
