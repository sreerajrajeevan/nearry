-- Create a private booking chat when the pass is issued. Reuse existing chats.
create or replace function open_confirmed_booking_chat() returns trigger as $$
begin
  if new.status = 'confirmed' and new.pass_code is not null then
    insert into conversations (booking_id, user_a, user_b)
    select new.id, least(new.customer_id, o.business_id), greatest(new.customer_id, o.business_id)
    from offers o
    where o.id = new.offer_id and new.customer_id <> o.business_id
      and account_active(new.customer_id) and account_active(o.business_id)
      and not users_blocked(new.customer_id, o.business_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;
revoke all on function open_confirmed_booking_chat() from public,anon,authenticated;

drop trigger if exists open_confirmed_booking_chat on bookings;
create trigger open_confirmed_booking_chat after insert or update of status on bookings
  for each row execute function open_confirmed_booking_chat();

-- Keep existing confirmed bookings accessible without reopening cleared chats.
insert into conversations (booking_id, user_a, user_b)
select b.id, least(b.customer_id, o.business_id), greatest(b.customer_id, o.business_id)
from bookings b join offers o on o.id = b.offer_id
where b.status = 'confirmed' and b.pass_code is not null
  and b.slot >= now() - interval '1 day' and b.customer_id <> o.business_id
  and account_active(b.customer_id) and account_active(o.business_id)
  and not users_blocked(b.customer_id, o.business_id)
on conflict do nothing;

-- Render the pass from live booking state, with no code in the transcript or push.
create or replace function conversation_safety(p_conversation uuid) returns jsonb as $$
 select jsonb_build_object('userId',p.id,'name',p.display_name,
   'isBusiness',p.account_type='business',
   'businessName',case when p.account_type='business' then nullif(btrim(p.business_name),'') end,
   'kind',case when c.booking_id is not null then 'booking' when c.ticket_id is not null then 'ticket' else 'plan' end,
   'ticketId',c.ticket_id,
   'bookingPass',case when b.customer_id=auth.uid() and b.status='confirmed' and b.pass_code is not null
      and account_active(c.user_a) and account_active(c.user_b) and not users_blocked(c.user_a,c.user_b)
      then jsonb_strip_nulls(jsonb_build_object(
        'code',b.pass_code,'offerTitle',offer.title,
        'businessName',coalesce(nullif(btrim(p.business_name),''),p.display_name),
        'slot',b.slot,'partySize',b.party_size,'checkedInAt',b.checked_in_at))
      end,
   'contextTitle',coalesce(post.title,offer.title,tk.title),
   'canMessage',account_active(c.user_a) and account_active(c.user_b) and not users_blocked(c.user_a,c.user_b),
   'blockedByMe',exists(select 1 from user_blocks where blocker_id=auth.uid() and blocked_id=p.id))
 from conversations c join profiles p on p.id=case when c.user_a=auth.uid() then c.user_b else c.user_a end
 left join posts post on post.id=c.post_id
 left join bookings b on b.id=c.booking_id
 left join offers offer on offer.id=b.offer_id
 left join ticket_listings tk on tk.id=c.ticket_id
 where c.id=p_conversation and auth.uid() in(c.user_a,c.user_b);
$$ language sql stable security definer set search_path=public;
