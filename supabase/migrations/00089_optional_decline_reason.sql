alter table public.join_requests
  add column decline_reason text
  check (char_length(decline_reason) <= 280);

-- Keep the one-argument RPC for installed app builds.
create function public.decline_join_request(p_request_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare p posts; r join_requests; pid uuid; reason text := nullif(btrim(p_reason), '');
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if char_length(reason) > 280 then raise exception 'Keep your reason under 280 characters.'; end if;
  select post_id into pid from join_requests where id = p_request_id;
  select * into p from posts where id = pid for update;
  if not found or p.author_id is distinct from auth.uid() then
    raise exception 'only the host can decline';
  end if;
  select * into r from join_requests where id = p_request_id and post_id = p.id for update;
  if not found or r.status <> 'pending' then raise exception 'request is not pending'; end if;
  update join_requests
    set status = 'declined', decline_count = decline_count + 1, decline_reason = reason
    where id = r.id;
end;
$$;

create or replace function public.decline_join_request(p_request_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  select public.decline_join_request(p_request_id, null);
$$;

revoke all on function public.decline_join_request(uuid, text) from public, anon;
grant execute on function public.decline_join_request(uuid, text) to authenticated;

create or replace function public.notify_join_request() returns trigger as $$
declare v_kind text; v_user uuid; v_title text; v_body text; v_auto boolean;
begin
  select p.auto_accept into v_auto from posts p where p.id = new.post_id;
  if tg_op = 'INSERT' then
    -- Auto-accept plans tell the host once the person has joined instead.
    if coalesce(v_auto, false) then return new; end if;
    v_kind := 'join_request';
    select p.author_id into v_user from posts p where p.id = new.post_id;
    select 'New join request',
           pr.display_name || ' wants to join "' || p.title || '"'
      into v_title, v_body
    from profiles pr, posts p
    where pr.id = new.requester_id and p.id = new.post_id;
  elsif tg_op = 'UPDATE' and new.status = 'approved' and old.status is distinct from 'approved' then
    v_kind := 'request_approved';
    v_user := new.requester_id;
    select 'Request approved', 'You''re in! "' || p.title || '"'
      into v_title, v_body from posts p where p.id = new.post_id;
    if coalesce(v_auto, false) then
      insert into notifications (user_id, kind, title, body, ref_id)
      select p.author_id, 'join_request', 'New player joined',
             pr.display_name || ' joined "' || p.title || '"', new.post_id
      from posts p, profiles pr where p.id = new.post_id and pr.id = new.requester_id;
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'declined' and old.status is distinct from 'declined' then
    v_kind := 'request_declined';
    v_user := new.requester_id;
    select 'Request declined', '"' || p.title || '" didn''t work out this time'
      into v_title, v_body from posts p where p.id = new.post_id;
  elsif tg_op = 'UPDATE' and new.status = 'full' and old.status is distinct from 'full' then
    v_kind := 'request_full';
    v_user := new.requester_id;
    select 'Slot full', '"' || p.title || '" filled up before your request was handled'
      into v_title, v_body from posts p where p.id = new.post_id;
  else
    return new;
  end if;

  if v_kind = 'request_declined' and nullif(btrim(new.decline_reason), '') is not null then
    v_body := v_body || E'\nReason: ' || new.decline_reason;
  end if;

  insert into notifications (user_id, kind, title, body, ref_id)
  values (v_user, v_kind, v_title, v_body, new.post_id);
  return new;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;
notify pgrst, 'reload schema';
