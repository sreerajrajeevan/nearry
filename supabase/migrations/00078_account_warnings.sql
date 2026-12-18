begin;

create table public.account_warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 200),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
alter table public.account_warnings enable row level security;
revoke all on public.account_warnings from public, anon, authenticated;
create unique index account_warning_pending on public.account_warnings(user_id) where acknowledged_at is null;
create index account_warning_history on public.account_warnings(user_id,created_at desc);

-- Keep the optional Auth and cleanup records in the same snapshot as the profile.
create function public.admin_account_snapshot(p_target uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id',p.id,'display_name',p.display_name,'business_name',p.business_name,
    'account_type',p.account_type,'verification_status',p.verification_status,
    'business_details',jsonb_build_object('category',p.business_details->>'category','area',p.business_details->>'area'),
    'created_at',p.created_at,'suspended_at',p.suspended_at,'deletion_requested_at',p.deletion_requested_at,
    'email',u.email,
    'warning',(select jsonb_build_object('message',w.message,'sent',w.created_at,'acknowledged',w.acknowledged_at)
      from account_warnings w where w.user_id=p.id order by w.created_at desc limit 1),
    'deletionJob',case when j.user_id is not null then jsonb_build_object(
      'user_id',j.user_id,'requested_at',j.requested_at,'attempts',j.attempts,
      'next_attempt_at',j.next_attempt_at,'last_error',j.last_error,'prepared_at',j.prepared_at,
      'started',j.prepared_at is not null or j.lease_id is not null or j.attempts>0) end
  ) from profiles p left join auth.users u on u.id=p.id
    left join account_deletion_jobs j on j.user_id=p.id where p.id=p_target;
$$;

create function public.admin_warn_account(p_actor uuid,p_target uuid,p_message text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from admin_console_members where user_id=p_actor and role='owner'
    and revoked_at is null and public.account_active(p_actor) for update;
  if not found then raise exception 'admin not authorized'; end if;
  if nullif(btrim(p_message),'') is null or char_length(p_message)>200 then
    raise exception 'Invalid warning message';
  end if;
  perform 1 from profiles where id=p_target and suspended_at is null
    and deletion_requested_at is null for update;
  if not found or p_target=p_actor or exists(select 1 from admin_console_members where user_id=p_target and revoked_at is null)
    then raise exception 'Account unavailable'; end if;
  insert into account_warnings(user_id,message) values(p_target,btrim(p_message))
    on conflict do nothing;
  if not found then raise exception 'Warning already pending'; end if;
  insert into admin_console_audit(actor_id,action,target_id,note)
    values(p_actor,'account:warn',p_target,btrim(p_message));
end;
$$;
revoke all on function public.admin_account_snapshot(uuid),public.admin_warn_account(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_account_snapshot(uuid),public.admin_warn_account(uuid,uuid,text) to service_role;

create function public.unread_with_warning() returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select public.unread_counts() || jsonb_build_object('warning',
    (select jsonb_build_object('id',id,'userId',user_id,'message',message) from account_warnings
      where user_id=auth.uid() and acknowledged_at is null and public.account_active(auth.uid())));
$$;
create function public.acknowledge_warning(p_id uuid) returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  update account_warnings set acknowledged_at=coalesce(acknowledged_at,now())
    where id=p_id and user_id=auth.uid();
  return found;
end;
$$;
revoke all on function public.unread_with_warning(),public.acknowledge_warning(uuid) from public,anon;
grant execute on function public.unread_with_warning(),public.acknowledge_warning(uuid) to authenticated;
commit;
