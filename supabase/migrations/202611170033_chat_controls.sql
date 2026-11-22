begin;
-- Existing reactions remain readable/removable; the current picker offers five.
alter table club_private.chat_reactions drop constraint chat_reactions_emoji_check;
alter table club_private.chat_reactions add constraint chat_reactions_emoji_check check (emoji in ('❤️','👍','😂','😭','🎉','😮','😢','🥾','🚗'));
update club_private.chat_settings s set muted=false from club_private.chat_channels c where c.id=s.channel_id and c.kind='announcements' and s.muted;
create or replace function public.chat_mute(channel uuid,muted boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if muted is null then raise exception 'Choose a notification setting.' using errcode='22023'; end if;
 if muted and exists(select 1 from club_private.chat_channels where id=channel and kind='announcements') then raise exception 'Announcements cannot be muted.' using errcode='22023'; end if;
 insert into club_private.chat_settings(channel_id,member_id,muted) values(channel,auth.uid(),muted) on conflict(channel_id,member_id) do update set muted=excluded.muted;
end;
$$;

create or replace function public.chat_react(message uuid,reaction text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_access(m.channel_id) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if m.system or m.deleted_at is not null then raise exception 'Message unavailable.'; end if;
 if reaction is null or reaction not in ('❤️','👍','😂','😭','🎉','😮','😢','🥾','🚗') or enabled is null or (enabled and reaction not in ('❤️','👍','😂','😭','🎉')) then raise exception 'Invalid reaction.' using errcode='22023'; end if;
 if enabled then insert into club_private.chat_reactions values(message,auth.uid(),reaction) on conflict do nothing;
 else delete from club_private.chat_reactions where message_id=message and member_id=auth.uid() and emoji=reaction; end if;
 perform club_private.chat_touch(m.channel_id);
end;
$$;

commit;
