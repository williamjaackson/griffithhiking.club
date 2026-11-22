begin;
create or replace function club_private.chat_can_dm(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select target<>auth.uid() and club_private.student_identity() is not null and club_private.chat_active(auth.uid()) and club_private.chat_active(target) and (
 club_private.is_officer()
 or exists(select 1 from club_private.chat_preferences where member_id=target and open_dms)
 or exists(select 1 from club_private.chat_channels c where c.kind='dm' and c.member_a=least(auth.uid(),target) and c.member_b=greatest(auth.uid(),target) and exists(select 1 from club_private.chat_messages m where m.channel_id=c.id and not m.system))
 or exists(select 1 from public.events e where e.published and club_private.chat_event_member(e.id,auth.uid()) and club_private.chat_event_member(e.id,target)));
$$;
commit;
