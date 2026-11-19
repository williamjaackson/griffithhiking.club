begin;
-- Resolve the opening position on the server, including unread messages older
-- than the latest page. Looking up a position never changes the read watermark.
create function public.chat_unread_window(channel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare first_unread uuid; result jsonb; bottom_seq bigint;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select m.id into first_unread from club_private.chat_messages m
 where m.channel_id=channel
 and m.seq>coalesce((select last_seq from club_private.chat_reads where channel_id=channel and member_id=auth.uid()),0)
 and m.author_id is distinct from auth.uid() and not m.system and m.deleted_at is null
 order by m.seq limit 1;
 if first_unread is not null then
   result:=public.chat_message_window(channel,first_unread);
 else
   result:=public.chat_history(channel);
   select min((m->>'seq')::bigint) into bottom_seq from jsonb_array_elements(result->'messages') m;
   result:=result||jsonb_build_object('hasNewer',false,'hasOlder',exists(select 1 from club_private.chat_messages where channel_id=channel and seq<bottom_seq));
 end if;
 return result||jsonb_build_object('unreadMessage',first_unread);
end;
$$;
revoke all on function public.chat_unread_window(uuid) from public,anon,authenticated;
grant execute on function public.chat_unread_window(uuid) to authenticated;
commit;
