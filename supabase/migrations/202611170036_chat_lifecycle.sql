begin;
alter table club_private.chat_channels add column locked_at timestamptz;
alter table club_private.chat_channels add column locked_by uuid references public.members(id) on delete set null;
alter table club_private.chat_channels add check(kind='event' or locked_at is null);
alter table club_private.chat_settings add column hidden boolean not null default false;
create function public.chat_lock(channel uuid,locked boolean) returns void
language plpgsql security definer set search_path='' as $$
declare c club_private.chat_channels; person text;
begin
 if not club_private.is_officer() or not club_private.chat_access(channel) then raise exception 'Admin access required.' using errcode='42501'; end if;
 select * into c from club_private.chat_channels where id=channel for update;
 if c.kind<>'event' or locked is null then raise exception 'Only event chats can be locked.' using errcode='22023'; end if;
 if (c.locked_at is not null)=locked then return; end if;
 update club_private.chat_channels set locked_at=case when locked then now() end,locked_by=case when locked then auth.uid() end where id=channel;
 select name into person from public.members where id=auth.uid();
 insert into club_private.chat_messages(id,channel_id,body,system)
 values(gen_random_uuid(),channel,coalesce(person,'An admin')||case when locked then ' locked this chat' else ' unlocked this chat' end,true);
 perform club_private.chat_touch(channel);
end;
$$;
create function public.chat_hide(channel uuid) returns void
language plpgsql security definer set search_path='' as $$
declare c club_private.chat_channels;
begin
 select * into c from club_private.chat_channels where id=channel for update;
 if not found or not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if c.kind<>'dm' then raise exception 'Leave the event to leave its chat.' using errcode='22023'; end if;
 insert into club_private.chat_settings(channel_id,member_id,hidden) values(channel,auth.uid(),true)
 on conflict(channel_id,member_id) do update set hidden=true;
 perform club_private.chat_touch(channel);
end;
$$;
create function club_private.chat_restore_dm() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not new.system and exists(select 1 from club_private.chat_channels where id=new.channel_id and kind='dm') then
 update club_private.chat_settings set hidden=false where channel_id=new.channel_id and member_id is distinct from new.author_id and hidden;
 end if;
 return new;
end;
$$;
create trigger chat_restore_dm after insert on club_private.chat_messages for each row execute function club_private.chat_restore_dm();


create or replace function club_private.chat_can_post(channel uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.chat_access(channel) and exists(select 1 from club_private.chat_channels c where c.id=channel and c.locked_at is null and (
 (c.kind='announcements' and club_private.is_officer())
 or (c.kind='event' and exists(select 1 from public.events e where e.id=c.event_id and e.cancelled_at is null))
 or (c.kind='dm' and club_private.chat_can_dm(case when c.member_a=auth.uid() then c.member_b else c.member_a end))));
$$;

create or replace function club_private.chat_summary(channel uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'kind',c.kind,'eventId',c.event_id,
 'title',case c.kind when 'announcements' then 'Announcements' when 'event' then e.title else p.person->>'name' end,
 'imageUrl',e.image_url,'peer',p.person,'canPost',club_private.chat_can_post(c.id),
 'canPin',club_private.chat_can_pin(channel),
 'locked',c.locked_at is not null,'canLock',c.kind='event' and club_private.is_officer(),
 'hidden',coalesce((select hidden from club_private.chat_settings where channel_id=c.id and member_id=auth.uid()),false),
 'notificationMode',coalesce((select case when muted then 'muted' when mentions_only then 'mentions' else 'all' end from club_private.chat_settings where channel_id=c.id and member_id=auth.uid()),'all'),
 'canModerate',club_private.member_role() in('admin','manager'),
 'canSeeReads',c.kind<>'announcements' or club_private.is_officer(),
 'cancelled',e.cancelled_at is not null,
 'preview',case when last.deleted_at is not null then 'Message deleted' else coalesce(nullif(last.body,''),case when last.id is not null then 'Photo' end) end,
 'updatedAt',coalesce(last.created_at,c.created_at),
 'unread',(select count(*) from club_private.chat_messages m where m.channel_id=c.id and m.seq>coalesce(r.last_seq,0) and m.author_id is distinct from auth.uid() and not m.system and m.deleted_at is null))
 from club_private.chat_channels c left join public.events e on e.id=c.event_id
 left join club_private.chat_reads r on r.channel_id=c.id and r.member_id=auth.uid()
 left join lateral(select club_private.chat_person(case when c.member_a=auth.uid() then c.member_b else c.member_a end) person) p on c.kind='dm'
 left join lateral(select * from club_private.chat_messages m where m.channel_id=c.id order by seq desc limit 1) last on true
 where c.id=channel;
$$;

create or replace function public.chat_open_dm(target_member uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare channel uuid;
begin
 if not club_private.chat_can_dm(target_member) then raise exception 'You can message members who share an event with you or accept messages from everyone.' using errcode='42501'; end if;
 insert into club_private.chat_channels(kind,member_a,member_b) values('dm',least(auth.uid(),target_member),greatest(auth.uid(),target_member)) on conflict(member_a,member_b) do nothing;
 select id into channel from club_private.chat_channels where member_a=least(auth.uid(),target_member) and member_b=greatest(auth.uid(),target_member) for update;
 update club_private.chat_settings set hidden=false where channel_id=channel and member_id=auth.uid();
 perform club_private.chat_touch(channel);
 return channel;
end;
$$;

create or replace function club_private.chat_registration_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare channel uuid; event uuid; member uuid; was_in boolean:=false; now_in boolean:=false; person text;
begin
 if tg_op='DELETE' then event:=old.event_id; member:=old.member_id; else event:=new.event_id; member:=new.member_id; end if;
 channel:=club_private.chat_event_channel(event);
 if channel is null then return coalesce(new,old); end if;
 -- Organisers belong independently of their registration.
 if exists(select 1 from club_private.event_organisers where event_id=event and member_id=member) then return coalesce(new,old); end if;
 if tg_op<>'INSERT' then was_in:=old.status='confirmed'; end if;
 if tg_op<>'DELETE' then now_in:=new.status='confirmed'; end if;
 if was_in=now_in then return coalesce(new,old); end if;
 perform 1 from club_private.chat_channels where id=channel for update;
 select name into person from public.members where id=member;
 insert into club_private.chat_messages(id,channel_id,body,system) values(gen_random_uuid(),channel,coalesce(person,'A member')||case when now_in then ' joined' else ' left' end,true);
 perform club_private.chat_touch(channel);
 return coalesce(new,old);
end;
$$;

drop trigger chat_registration_changed on club_private.event_registrations;
create trigger chat_registration_changed after insert or update or delete on club_private.event_registrations for each row execute function club_private.chat_registration_changed();

create or replace function public.chat_react(message uuid,reaction text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_access(m.channel_id) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if exists(select 1 from club_private.chat_channels where id=m.channel_id and locked_at is not null) then raise exception 'Chat locked.' using errcode='42501'; end if;
 if m.system or m.deleted_at is not null then raise exception 'Message unavailable.'; end if;
 if reaction is null or reaction not in ('❤️','👍','😂','😭','🎉','😮','😢','🥾','🚗') or enabled is null or (enabled and reaction not in ('❤️','👍','😂','😭','🎉')) then raise exception 'Invalid reaction.' using errcode='22023'; end if;
 if enabled then insert into club_private.chat_reactions values(message,auth.uid(),reaction) on conflict do nothing;
 else delete from club_private.chat_reactions where message_id=message and member_id=auth.uid() and emoji=reaction; end if;
 perform club_private.chat_touch(m.channel_id);
end;
$$;

revoke all on function public.chat_lock(uuid,boolean),public.chat_hide(uuid) from public,anon,authenticated;
grant execute on function public.chat_lock(uuid,boolean),public.chat_hide(uuid) to authenticated;
revoke all on function club_private.chat_restore_dm() from public,anon,authenticated;
commit;
