-- Only return a combined public badge. Phone numbers stay in Auth.
create function public.is_personal_profile_verified(p_user uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
    and account_active(auth.uid())
    and visible_author(p_user)
    and is_personal_selfie_checked(p_user)
    and exists (
      select 1 from auth.users u
      where u.id = p_user
        and nullif(u.phone, '') is not null
        and u.phone_confirmed_at is not null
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
