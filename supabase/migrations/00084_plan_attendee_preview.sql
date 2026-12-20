-- Expose only the public identity of approved attendees, never join requests.
create function public.list_plan_attendees(p_post_id uuid)
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select pr.id, coalesce(nullif(btrim(pr.display_name), ''), 'Nearry member')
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
