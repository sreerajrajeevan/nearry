-- The Chats badge counts chats with something unread, not every unread message.
-- Per-chat counts inside the inbox are unchanged.
create or replace function public.unread_counts() returns jsonb as $$
declare result jsonb; notices bigint; others bigint; direct_count bigint; group_count bigint;
begin
 if not account_active(auth.uid()) then return jsonb_build_object('messages',0,'notifications',0,'other_notifications',0);end if;
 select count(distinct m.conversation_id) into direct_count from messages m join conversations c on c.id=m.conversation_id
 left join conversation_reads r on r.conversation_id=c.id and r.user_id=auth.uid()
 left join conversation_clears d on d.conversation_id=c.id and d.user_id=auth.uid()
 where (c.user_a=auth.uid() or c.user_b=auth.uid()) and m.sender_id<>auth.uid()
 and account_active(c.user_a) and account_active(c.user_b) and not users_blocked(c.user_a,c.user_b)
 and m.created_at>greatest(coalesce(r.last_read_at,'1970-01-01'::timestamptz),coalesce(d.cleared_at,'1970-01-01'::timestamptz));
 with eligible as materialized(
 select g.id from plan_groups g where g.post_id in(select id from posts where author_id=auth.uid() union select post_id from join_requests where requester_id=auth.uid() and status='approved') and plan_group_member(g.id,auth.uid())
 ) select count(distinct m.group_id) into group_count from eligible g join plan_group_messages m on m.group_id=g.id left join plan_group_reads r on r.group_id=g.id and r.user_id=auth.uid() where m.sender_id<>auth.uid() and m.seq>coalesce(r.last_seq,0) and visible_author(m.sender_id) and content_visible('plan_message',m.id);
 result=jsonb_build_object('messages',direct_count+group_count);
 select count(distinct case when thread_key is null then id::text else kind||':'||thread_key::text end),
 count(*) filter(where kind not in ('message','plan_group_message')) into notices,others
 from notifications where user_id=auth.uid() and read_at is null and notification_allowed(auth.uid(),kind,ref_id);
 return result||jsonb_build_object('notifications',notices,'other_notifications',others);
end;
$$ language plpgsql stable security definer set search_path=public,pg_temp;
