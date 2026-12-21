create or replace function public.invalidate_selfie_on_avatar_change() returns trigger as $$
declare r personal_selfie_reviews; old_path text; new_path text;
begin
 select * into r from personal_selfie_reviews where user_id=new.id for update;
 if found and r.status = 'verified' then
  -- Keep the account's approval and release the old avatar for cleanup.
  update personal_selfie_reviews set avatar_path=null,avatar_url_at_submission=null
   where user_id=new.id;
 elsif found and r.status = 'pending' then
  update personal_selfie_reviews set status='unverified',selfie_path=null,avatar_url_at_submission=null,avatar_path=null,
   note='Profile photo changed. You can submit a new selfie.',reviewed_at=now() where user_id=new.id;
  if r.selfie_path is not null then insert into media_cleanup_jobs(bucket,path)values('selfie_proofs',r.selfie_path) on conflict(path) do nothing;end if;
 end if;
 old_path:=split_part(split_part(old.avatar_url,'/storage/v1/object/public/avatars/',2),'?',1);
 new_path:=split_part(split_part(new.avatar_url,'/storage/v1/object/public/avatars/',2),'?',1);
 if nullif(old_path,'') is not null and split_part(old_path,'/',1)=new.id::text and old_path is distinct from new_path then
  insert into media_cleanup_jobs(bucket,path)values('avatars',old_path) on conflict(path) do nothing;
 end if;
 return new;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

create or replace function public.is_personal_selfie_checked(p_user uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists (
    select 1 from personal_selfie_reviews r join profiles p on p.id = r.user_id
    where r.user_id = p_user and r.status = 'verified'
      and p.account_type = 'personal' and account_active(p_user)
  );
$$;

-- Restore approvals explicitly invalidated by the old avatar trigger.
-- A withdrawn review has no note; a newer submission has a different ID.
update personal_selfie_reviews r
set status = 'verified', note = null, reviewed_at = approval.approved_at
from (
  select target_id, max(created_at) as approved_at
  from admin_console_audit where action = 'selfie:verified' group by target_id
) approval
where r.submission_id = approval.target_id
  and r.status = 'unverified'
  and r.note = 'Profile photo changed. You can submit a new selfie.';

create or replace function public.review_personal_selfie(p_user uuid,p_submission uuid,p_decision text,p_note text default '') returns void as $$
declare p profiles; r personal_selfie_reviews;
begin
 if p_decision is null or p_decision not in ('verified','rejected') or char_length(coalesce(p_note,''))>200 then raise exception 'Invalid selfie decision';end if;
 if p_decision='rejected' and nullif(btrim(p_note),'') is null then raise exception 'Review reason required';end if;
 -- All avatar/submit/review paths lock profile first, then review.
 select * into p from profiles where id=p_user for update;
 select * into r from personal_selfie_reviews where user_id=p_user for update;
 if r.status is distinct from 'pending' or r.submission_id is distinct from p_submission
  or r.selfie_path is null or r.submitted_at<=now()-interval '7 days'
  or p.avatar_url is distinct from r.avatar_url_at_submission then raise exception 'Review unavailable, expired or changed; refresh the queue';end if;
 if not account_active(p_user) or p.account_type<>'personal' then raise exception 'Review unavailable for an inactive account';end if;
 if p_decision='verified' and (not exists(select 1 from storage.objects where bucket_id='selfie_proofs' and name=r.selfie_path)
  or not exists(select 1 from storage.objects where bucket_id='avatars' and name=r.avatar_path)) then raise exception 'Review unavailable: comparison photo is missing';end if;
 update personal_selfie_reviews set selfie_path=null,status=p_decision,note=case when p_decision='rejected' then btrim(p_note) else null end,reviewed_at=now() where user_id=p_user;
 insert into media_cleanup_jobs(bucket,path)values('selfie_proofs',r.selfie_path) on conflict(path) do nothing;
 insert into notifications(user_id,kind,title,body)values(p_user,'selfie_review',
  case when p_decision='verified' then 'Selfie approved' else 'Your selfie needs another try' end,
  case when p_decision='verified' then 'Your selfie check is complete. Open Verify profile to see your progress.' else btrim(p_note) end);
end;
$$ language plpgsql security definer set search_path=public,pg_temp;

-- Pending codes and verified sender hashes are private server records.
create table public.profile_whatsapp_checks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code uuid unique,
  expires_at timestamptz,
  sender_hash text unique,
  verified_at timestamptz
);
alter table public.profile_whatsapp_checks enable row level security;
revoke all on public.profile_whatsapp_checks from public, anon, authenticated;

create function public.start_profile_whatsapp_check()
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  viewer uuid := auth.uid();
  challenge uuid;
begin
  perform 1 from profiles where id = viewer and account_type = 'personal'
    and account_active(viewer) for update;
  if not found then raise exception 'Sign in with an active personal account'; end if;
  select code into challenge from profile_whatsapp_checks
    where user_id = viewer and expires_at > now();
  if challenge is not null then return challenge; end if;
  insert into profile_whatsapp_checks(user_id, code, expires_at)
    values (viewer, gen_random_uuid(), now() + interval '10 minutes')
  on conflict (user_id) do update set code = excluded.code, expires_at = excluded.expires_at
    where profile_whatsapp_checks.verified_at is null
  returning code into challenge;
  return challenge;
end;
$$;

create function public.complete_profile_whatsapp_check(p_code uuid, p_sender_hash text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_sender_hash is null or p_sender_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  update profile_whatsapp_checks
  set code = null, expires_at = null, sender_hash = p_sender_hash, verified_at = now()
  where code = p_code and expires_at > now() and verified_at is null
    and account_active(user_id);
  return found;
exception when unique_violation then
  return false;
end;
$$;

create function public.is_own_whatsapp_verified()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from profile_whatsapp_checks where user_id = auth.uid()
    and account_active(user_id) and verified_at is not null);
$$;

revoke all on function public.start_profile_whatsapp_check(), public.is_own_whatsapp_verified()
  from public, anon;
grant execute on function public.start_profile_whatsapp_check(), public.is_own_whatsapp_verified()
  to authenticated;
revoke all on function public.complete_profile_whatsapp_check(uuid, text)
  from public, anon, authenticated;
grant execute on function public.complete_profile_whatsapp_check(uuid, text) to service_role;

-- Only return a combined public badge. WhatsApp sender identifiers stay private.
create function public.is_personal_profile_verified(p_user uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
    and account_active(auth.uid())
    and visible_author(p_user)
    and is_personal_selfie_checked(p_user)
    and exists (
      select 1 from profile_whatsapp_checks w
      where w.user_id = p_user and w.verified_at is not null
    );
$$;

revoke all on function public.is_personal_profile_verified(uuid) from public, anon;
grant execute on function public.is_personal_profile_verified(uuid) to authenticated;
-- The additional field is compatible with clients that read name and user ID.
drop function public.list_plan_attendees(uuid);
create function public.list_plan_attendees(p_post_id uuid)
returns table (user_id uuid, display_name text, profile_verified boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select pr.id, coalesce(nullif(btrim(pr.display_name), ''), 'Nearry member'), is_personal_profile_verified(pr.id)
  from posts p
  join join_requests r on r.post_id = p.id and r.status = 'approved'
  join profiles pr on pr.id = r.requester_id
  where p.id = p_post_id
    and auth.uid() is not null
    and account_active(auth.uid())
    and content_visible('post', p.id)
    and visible_author(p.author_id)
    and visible_author(pr.id)
  order by r.created_at, r.id;
$$;
revoke all on function public.list_plan_attendees(uuid) from public, anon;
grant execute on function public.list_plan_attendees(uuid) to authenticated;
notify pgrst, 'reload schema';
