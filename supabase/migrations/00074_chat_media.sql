-- Chat media: voice messages in every chat, photos in spare-tickets chats only
-- (e.g. the ticket QR). Files live in a private bucket under
--   dm/<conversation>/<sender>/<key>.<ext>   or   group/<plan group>/<sender>/<key>.<ext>
-- and only the chat's members can read them (through short-lived signed links).
-- A media message keeps a plain-text body ("🎤 Voice message" / "📷 Photo") so
-- chat lists, notifications and reports keep working unchanged.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat_media', 'chat_media', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table messages add column media_kind text check (media_kind in ('image', 'voice'));
alter table messages add column media_path text unique;
alter table messages add column media_duration_ms int check (media_duration_ms between 500 and 120000);
alter table messages add constraint messages_media_shape check (
  (media_kind is null and media_path is null and media_duration_ms is null)
  or (media_kind = 'image' and media_path is not null and media_duration_ms is null)
  or (media_kind = 'voice' and media_path is not null and media_duration_ms is not null));

alter table plan_group_messages add column media_kind text check (media_kind = 'voice');
alter table plan_group_messages add column media_path text unique;
alter table plan_group_messages add column media_duration_ms int check (media_duration_ms between 500 and 120000);
alter table plan_group_messages add constraint plan_group_messages_media_shape check (
  (media_kind is null and media_path is null and media_duration_ms is null)
  or (media_kind = 'voice' and media_path is not null and media_duration_ms is not null));

-- ── Who may use a chat's media folder ────────────────────
-- "send": a member who can message right now (voice anywhere, photos in ticket chats).
-- "read": any member of the chat.
create or replace function chat_media_allowed(p_path text, p_user uuid, p_mode text) returns boolean as $$
declare
  v_parts text[] := regexp_match(coalesce(p_path, ''),
    '^(dm|group)/([0-9a-f-]{36})/([0-9a-f-]{36})/[A-Za-z0-9-]{8,100}\.(jpg|jpeg|png|webp|m4a)$');
  v_scope text;
  v_container uuid;
  v_kind text;
  c conversations;
begin
  if v_parts is null or p_user is null then return false; end if;
  v_scope := v_parts[1];
  v_container := v_parts[2]::uuid;
  v_kind := case when v_parts[4] = 'm4a' then 'voice' else 'image' end;
  if p_mode = 'send' and v_parts[3] <> p_user::text then return false; end if;
  if v_scope = 'dm' then
    select * into c from conversations where id = v_container;
    if not found or p_user not in (c.user_a, c.user_b) then return false; end if;
    if p_mode = 'read' then return true; end if;
    return account_active(c.user_a) and account_active(c.user_b) and not users_blocked(c.user_a, c.user_b)
      and (v_kind = 'voice' or c.ticket_id is not null);
  end if;
  -- Plan groups: voice only.
  if v_kind <> 'voice' or not plan_group_member(v_container, p_user) then return false; end if;
  return p_mode = 'read' or not exists(select 1 from plan_groups g join posts p on p.id = g.post_id
    where g.id = v_container and p.status = 'cancelled');
end;
$$ language plpgsql stable security definer set search_path = public, pg_temp;

create or replace function chat_media_upload_ok(p_path text) returns boolean as $$
  select chat_media_allowed(p_path, auth.uid(), 'send')
    and (select count(*) from storage.objects o where o.bucket_id = 'chat_media'
      and split_part(o.name, '/', 3) = auth.uid()::text and o.created_at > now() - interval '1 hour') < 60
$$ language sql stable security definer set search_path = public, pg_temp;

create or replace function chat_media_read_ok(p_path text) returns boolean as $$
  select chat_media_allowed(p_path, auth.uid(), 'read')
$$ language sql stable security definer set search_path = public, pg_temp;

revoke all on function chat_media_allowed(text, uuid, text) from public, anon, authenticated;
revoke all on function chat_media_upload_ok(text), chat_media_read_ok(text) from public, anon;
grant execute on function chat_media_upload_ok(text), chat_media_read_ok(text) to authenticated;

create policy "chat members upload media" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat_media' and chat_media_upload_ok(name));
-- Retrying a send re-uploads to the same path.
create policy "chat senders replace their media" on storage.objects for update to authenticated
  using (bucket_id = 'chat_media' and chat_media_upload_ok(name))
  with check (bucket_id = 'chat_media' and chat_media_upload_ok(name));
create policy "chat members read media" on storage.objects for select to authenticated
  using (bucket_id = 'chat_media' and chat_media_read_ok(name));

-- ── Sending ──────────────────────────────────────────────
create or replace function chat_media_label(p_kind text) returns text as $$
  select case when p_kind = 'image' then '📷 Photo' else '🎤 Voice message' end
$$ language sql immutable set search_path = public, pg_temp;
revoke all on function chat_media_label(text) from public, anon, authenticated;

create or replace function send_direct_media(p_conversation uuid, p_kind text, p_path text,
  p_duration_ms int, p_client_key text) returns jsonb as $$
declare
  c conversations;
  m messages;
begin
  if auth.uid() is null or not account_active(auth.uid()) then raise exception 'Sign in first'; end if;
  if p_client_key is null or char_length(p_client_key) not between 8 and 100 then raise exception 'Invalid send'; end if;
  if p_kind not in ('image', 'voice') then raise exception 'Invalid attachment'; end if;
  perform 1 from profiles where id = auth.uid() for update;
  select * into c from conversations where id = p_conversation;
  if not found or auth.uid() not in (c.user_a, c.user_b) then raise exception 'Conversation unavailable'; end if;
  select * into m from messages where conversation_id = p_conversation and sender_id = auth.uid() and client_key = p_client_key;
  if found then
    if m.media_path is distinct from p_path then raise exception 'This send was already used for another message'; end if;
    return to_jsonb(m) || jsonb_build_object('sender', jsonb_build_object('display_name',
      (select display_name from profiles where id = auth.uid())));
  end if;
  if p_kind = 'image' and c.ticket_id is null then raise exception 'Photos can only be sent in spare-tickets chats.'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> 'dm' or split_part(p_path, '/', 2) <> p_conversation::text
     or (p_kind = 'voice') <> (p_path like '%.m4a') or not chat_media_allowed(p_path, auth.uid(), 'send') then
    raise exception 'Invalid attachment'; end if;
  if p_kind = 'voice' and (p_duration_ms is null or p_duration_ms not between 500 and 120000) then
    raise exception 'Voice messages can be up to 2 minutes.'; end if;
  if not exists(select 1 from storage.objects where bucket_id = 'chat_media' and name = p_path) then
    raise exception 'The upload didn''t finish. Please try again.'; end if;
  if p_kind = 'image' and (select count(*) from messages where conversation_id = p_conversation
      and sender_id = auth.uid() and media_kind = 'image') >= 20 then
    raise exception 'You can send up to 20 photos in this chat.'; end if;
  insert into messages (conversation_id, sender_id, body, client_key, media_kind, media_path, media_duration_ms)
  values (p_conversation, auth.uid(), chat_media_label(p_kind), p_client_key, p_kind, p_path,
    case when p_kind = 'voice' then p_duration_ms end)
  returning * into m;
  return to_jsonb(m) || jsonb_build_object('sender', jsonb_build_object('display_name',
    (select display_name from profiles where id = auth.uid())));
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function send_plan_group_media(p_group_id uuid, p_kind text, p_path text,
  p_duration_ms int, p_client_key text) returns jsonb as $$
declare
  pid uuid;
  p posts;
  m plan_group_messages;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nearry-plan-chat:' || auth.uid()::text, 0));
  if p_kind is distinct from 'voice' then raise exception 'Only voice messages can be sent in group chats.'; end if;
  if p_client_key is null or char_length(p_client_key) not between 8 and 100 then raise exception 'Invalid send'; end if;
  select post_id into pid from plan_groups where id = p_group_id;
  select * into p from posts where id = pid for update;
  if not plan_group_member(p_group_id, auth.uid()) then raise exception 'You are no longer in this plan group'; end if;
  if p.status = 'cancelled' then raise exception 'This plan was cancelled. The group is read-only.'; end if;
  select * into m from plan_group_messages where group_id = p_group_id and sender_id = auth.uid() and client_key = p_client_key;
  if found then
    if m.media_path is distinct from p_path then raise exception 'This retry key belongs to a different message'; end if;
    return to_jsonb(m) || jsonb_build_object('sender_name', (select display_name from profiles where id = m.sender_id));
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> 'group' or split_part(p_path, '/', 2) <> p_group_id::text
     or p_path not like '%.m4a' or not chat_media_allowed(p_path, auth.uid(), 'send') then
    raise exception 'Invalid attachment'; end if;
  if p_duration_ms is null or p_duration_ms not between 500 and 120000 then
    raise exception 'Voice messages can be up to 2 minutes.'; end if;
  if not exists(select 1 from storage.objects where bucket_id = 'chat_media' and name = p_path) then
    raise exception 'The upload didn''t finish. Please try again.'; end if;
  if (select count(*) from plan_group_messages where sender_id = auth.uid()
      and created_at > clock_timestamp() - interval '1 minute') >= 30 then
    raise exception 'Please wait a moment before sending more messages'; end if;
  insert into plan_group_messages (group_id, sender_id, body, client_key, media_kind, media_path, media_duration_ms)
  values (p_group_id, auth.uid(), chat_media_label('voice'), p_client_key, 'voice', p_path, p_duration_ms)
  returning * into m;
  return to_jsonb(m) || jsonb_build_object('sender_name', (select display_name from profiles where id = m.sender_id));
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke all on function send_direct_media(uuid, text, text, int, text),
  send_plan_group_media(uuid, text, text, int, text) from public, anon;
grant execute on function send_direct_media(uuid, text, text, int, text),
  send_plan_group_media(uuid, text, text, int, text) to authenticated;

-- ── Cleanup: deleted or moderated media leaves storage too ─
alter table media_cleanup_jobs drop constraint if exists media_cleanup_jobs_bucket_check;
alter table media_cleanup_jobs add constraint media_cleanup_jobs_bucket_check
  check (bucket in ('photos', 'avatars', 'selfie_proofs', 'chat_media'));

create or replace function queue_chat_media_cleanup() returns trigger as $$
begin
  if old.media_path is not null then
    insert into media_cleanup_jobs (bucket, path) values ('chat_media', old.media_path) on conflict (path) do nothing;
  end if;
  return old;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke all on function queue_chat_media_cleanup() from public, anon, authenticated;
create trigger queue_chat_media_cleanup after delete on messages
  for each row execute function queue_chat_media_cleanup();
create trigger queue_chat_media_cleanup after delete on plan_group_messages
  for each row execute function queue_chat_media_cleanup();

-- A message a moderator removes is hidden, not deleted; drop its file anyway.
create or replace function queue_removed_chat_media() returns trigger as $$
begin
  insert into media_cleanup_jobs (bucket, path)
  select 'chat_media', m.media_path from messages m
   where new.target_kind = 'message' and m.id = new.target_id and m.media_path is not null
  union all
  select 'chat_media', g.media_path from plan_group_messages g
   where new.target_kind = 'plan_message' and g.id = new.target_id and g.media_path is not null
  on conflict (path) do nothing;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke all on function queue_removed_chat_media() from public, anon, authenticated;
create trigger queue_removed_chat_media after insert on removed_content
  for each row execute function queue_removed_chat_media();
