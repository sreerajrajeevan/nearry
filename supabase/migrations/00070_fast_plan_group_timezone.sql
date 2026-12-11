-- list_my_plan_groups validated the caller's time zone by searching
-- pg_timezone_names, which reads the time-zone files on disk: up to ~300 ms
-- per call on a fresh connection, most of the plan-chat list's time.
-- safe_timezone asks Postgres to use the zone directly and falls back to
-- Asia/Kolkata for anything that isn't a valid IANA-style name.
create or replace function safe_timezone(p_zone text) returns text as $$
begin
  if p_zone is null or length(p_zone) > 64
     or p_zone !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$' then
    return 'Asia/Kolkata';
  end if;
  perform timezone(p_zone, now());
  return p_zone;
exception when others then
  return 'Asia/Kolkata';
end;
$$ language plpgsql stable set search_path=pg_catalog,pg_temp;

revoke all on function safe_timezone(text) from public, anon, authenticated;

create or replace function list_my_plan_groups(p_timezone text) returns jsonb as $$
 with zone as (
   select safe_timezone(p_timezone) name
 ), eligible as materialized (
   select g.id,g.post_id,g.name,g.created_at,p.author_id,p.title,p.starts_at,p.status,p.venue_name,p.plan_details,
     case when p.status='cancelled' then 3
       when timezone(z.name,p.starts_at)::date=timezone(z.name,now())::date
         or (p.starts_at<=now() and p.starts_at+coalesce((p.plan_details->>'durationMinutes')::int,0)*interval '1 minute'>now()) then 0
       when p.starts_at>now() then 1 else 2 end priority,
     case when p.starts_at+coalesce((p.plan_details->>'durationMinutes')::int,0)*interval '1 minute'<=now() then 1 else 0 end finished
   from plan_groups g join posts p on p.id=g.post_id cross join zone z
   where g.post_id in(select id from posts where author_id=auth.uid() union select post_id from join_requests where requester_id=auth.uid() and status='approved')
     and plan_group_member(g.id,auth.uid())
 ), ranked as materialized (
   select * from eligible
   order by priority,case when priority=0 then finished else 0 end,
     case when priority in(0,1) then starts_at end,
     case when priority in(2,3) then starts_at end desc,id
   limit 200
 ), cards as (
   select jsonb_build_object('id',g.id,'postId',g.post_id,'name',g.name,'hostId',g.author_id,'planTitle',g.title,
     'startsAt',g.starts_at,'durationMinutes',g.plan_details->'durationMinutes','venueName',g.venue_name,'activity',g.plan_details->>'activity',
     'cancelled',g.status='cancelled','memberCount',1+approved_join_count(g.post_id),
     'lastBody',last_msg.body,'lastAt',last_msg.created_at,'lastSenderName',last_msg.sender_name,
     'unreadCount',(select count(*) from plan_group_messages m where m.group_id=g.id and m.sender_id<>auth.uid() and m.seq>coalesce(rd.last_seq,0) and visible_author(m.sender_id) and content_visible('plan_message',m.id))) item,
     g.id,g.priority,g.finished,g.starts_at
   from ranked g left join plan_group_reads rd on rd.group_id=g.id and rd.user_id=auth.uid()
   left join lateral(
     select m.body,m.created_at,s.display_name sender_name
     from plan_group_messages m join profiles s on s.id=m.sender_id
     where m.group_id=g.id and visible_author(m.sender_id) and content_visible('plan_message',m.id)
     order by m.seq desc limit 1
   ) last_msg on true
 )
 select coalesce(jsonb_agg(item order by priority,case when priority=0 then finished else 0 end,
   case when priority in(0,1) then starts_at end,
   case when priority in(2,3) then starts_at end desc,id),'[]'::jsonb) from cards;
$$ language sql stable security definer set search_path=public,pg_temp;

revoke all on function list_my_plan_groups(text) from public, anon;
grant execute on function list_my_plan_groups(text) to authenticated;
