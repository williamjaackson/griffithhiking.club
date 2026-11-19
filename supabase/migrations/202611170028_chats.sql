begin;

-- Message content and readership are exposed only through authorised RPCs.
create table club_private.chat_channels (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('announcements','event','dm')),
 event_id uuid unique references public.events(id) on delete cascade,
 member_a uuid references public.members(id) on delete cascade,
 member_b uuid references public.members(id) on delete cascade,
 created_at timestamptz not null default now(),
 unique(member_a,member_b),
 check ((kind='event' and event_id is not null and member_a is null and member_b is null)
 or (kind='dm' and event_id is null and member_a is not null and member_b is not null and member_a < member_b)
 or (kind='announcements' and event_id is null and member_a is null and member_b is null))
);
create unique index chat_single_announcement on club_private.chat_channels(kind) where kind='announcements';
create table club_private.chat_messages (
 id uuid primary key,
 seq bigint generated always as identity unique,
 channel_id uuid not null references club_private.chat_channels(id) on delete cascade,
 author_id uuid references public.members(id) on delete set null,
 body text not null check(length(body)<=4000),
 system boolean not null default false,
 created_at timestamptz not null default now(),
 deleted_at timestamptz,
 deleted_by uuid references public.members(id) on delete set null
);
create index chat_messages_page on club_private.chat_messages(channel_id,seq desc);
create table club_private.chat_reads (
 channel_id uuid not null references club_private.chat_channels(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 last_seq bigint not null default 0,
 read_at timestamptz not null default now(),
 primary key(channel_id,member_id)
);
create table club_private.chat_reactions (
 message_id uuid not null references club_private.chat_messages(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 emoji text not null check(emoji in ('❤️','👍','😂','🎉','😮','😢','🥾','🚗')),
 primary key(message_id,member_id,emoji)
);
create table club_private.chat_preferences (
 member_id uuid primary key references public.members(id) on delete cascade,
 open_dms boolean not null default false
);
alter table club_private.chat_channels enable row level security;
alter table club_private.chat_messages enable row level security;
alter table club_private.chat_reads enable row level security;
alter table club_private.chat_reactions enable row level security;
alter table club_private.chat_preferences enable row level security;
revoke all on club_private.chat_channels,club_private.chat_messages,club_private.chat_reads,club_private.chat_reactions,club_private.chat_preferences from public,anon,authenticated;

create function club_private.chat_active(who uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members where id=who and status='active' and (valid_until is null or valid_until >= (now() at time zone 'Australia/Brisbane')::date));
$$;
create function club_private.chat_event_member(event uuid,who uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.event_registrations where event_id=event and member_id=who and status='confirmed')
 or exists(select 1 from club_private.event_organisers where event_id=event and member_id=who);
$$;
create function club_private.chat_access(channel uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.student_identity() is not null and club_private.chat_active(auth.uid()) and exists(
 select 1 from club_private.chat_channels c where c.id=channel and (
 c.kind='announcements' or (c.kind='dm' and auth.uid() in(c.member_a,c.member_b))
 or (c.kind='event' and exists(select 1 from public.events e where e.id=c.event_id and e.published) and club_private.chat_event_member(c.event_id,auth.uid()))));
$$;
create function club_private.chat_can_dm(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select target<>auth.uid() and club_private.student_identity() is not null and club_private.chat_active(auth.uid()) and club_private.chat_active(target) and (
 exists(select 1 from club_private.chat_preferences where member_id=target and open_dms)
 or exists(select 1 from club_private.chat_channels c where c.kind='dm' and c.member_a=least(auth.uid(),target) and c.member_b=greatest(auth.uid(),target) and exists(select 1 from club_private.chat_messages m where m.channel_id=c.id and not m.system))
 or exists(select 1 from public.events e where e.published and club_private.chat_event_member(e.id,auth.uid()) and club_private.chat_event_member(e.id,target)));
$$;
create function club_private.chat_person(who uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'name',m.name,'avatarSeed',s.seed,'isOfficer',o.user_id is not null,'role',case when o.user_id is not null then 'admin' else coalesce(r.role,'default') end)
 from public.members m left join club_private.member_avatar_seeds s on s.member_id=m.id
 left join club_private.officers o on o.user_id=m.id left join club_private.member_roles r on r.member_id=m.id where m.id=who;
$$;
create function club_private.chat_can_post(channel uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.chat_access(channel) and exists(select 1 from club_private.chat_channels c where c.id=channel and (
 (c.kind='announcements' and club_private.is_officer())
 or (c.kind='event' and exists(select 1 from public.events e where e.id=c.event_id and e.cancelled_at is null))
 or (c.kind='dm' and club_private.chat_can_dm(case when c.member_a=auth.uid() then c.member_b else c.member_a end))));
$$;
-- A content-free change signal. Actual content, members and read receipts remain private.
create table public.chat_activity (
 channel_id uuid primary key references club_private.chat_channels(id) on delete cascade,
 revision bigint not null default 0
);
alter table public.chat_activity enable row level security;
revoke all on public.chat_activity from public,anon,authenticated;
grant select on public.chat_activity to authenticated;
create policy chat_activity_visible on public.chat_activity for select to authenticated using(club_private.chat_access(channel_id));
alter publication supabase_realtime add table public.chat_activity;
create function club_private.chat_touch(channel uuid) returns void
language sql security definer set search_path='' as $$
 insert into public.chat_activity(channel_id,revision) values(channel,1) on conflict(channel_id) do update set revision=public.chat_activity.revision+1;
$$;
create function club_private.chat_event_channel(event uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare channel uuid;
begin
 if not exists(select 1 from public.events where id=event and published) then return null; end if;
 insert into club_private.chat_channels(kind,event_id) values('event',event) on conflict(event_id) do nothing;
 select id into channel from club_private.chat_channels where event_id=event;
 return channel;
end;
$$;
insert into club_private.chat_channels(kind) values('announcements');
insert into club_private.chat_channels(kind,event_id) select 'event',id from public.events where published;
insert into public.chat_activity(channel_id) select id from club_private.chat_channels;

create function club_private.chat_event_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare channel uuid;
begin
 channel:=club_private.chat_event_channel(new.id);
 if channel is not null then perform club_private.chat_touch(channel); end if;
 return new;
end;
$$;
create trigger chat_event_changed after insert or update on public.events for each row execute function club_private.chat_event_changed();
create function club_private.chat_registration_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare channel uuid; was_in boolean:=false; now_in boolean:=false; person text;
begin
 channel:=club_private.chat_event_channel(new.event_id);
 if channel is null then return new; end if;
 -- Organisers already belong regardless of registration status.
 if exists(select 1 from club_private.event_organisers where event_id=new.event_id and member_id=new.member_id) then return new; end if;
 if tg_op='UPDATE' then was_in:=old.status='confirmed'; end if;
 now_in:=new.status='confirmed';
 if was_in=now_in then return new; end if;
 perform 1 from club_private.chat_channels where id=channel for update;
 select name into person from public.members where id=new.member_id;
 insert into club_private.chat_messages(id,channel_id,body,system) values(gen_random_uuid(),channel,coalesce(person,'A member')||case when now_in then ' joined' else ' left' end,true);
 perform club_private.chat_touch(channel);
 return new;
end;
$$;
create trigger chat_registration_changed after insert or update on club_private.event_registrations for each row execute function club_private.chat_registration_changed();
create function club_private.chat_organiser_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare channel uuid; old_id uuid; new_id uuid; event uuid; person text;
begin
 if tg_op<>'INSERT' then old_id:=old.member_id; event:=old.event_id; end if;
 if tg_op<>'DELETE' then new_id:=new.member_id; event:=new.event_id; end if;
 if old_id is not distinct from new_id then return coalesce(new,old); end if;
 channel:=club_private.chat_event_channel(event);
 if channel is null then return coalesce(new,old); end if;
 perform 1 from club_private.chat_channels where id=channel for update;
 if old_id is not null and not exists(select 1 from club_private.event_registrations where event_id=event and member_id=old_id and status='confirmed') then
  select name into person from public.members where id=old_id;
  insert into club_private.chat_messages(id,channel_id,body,system) values(gen_random_uuid(),channel,coalesce(person,'A member')||' left',true);
 end if;
 if new_id is not null and not exists(select 1 from club_private.event_registrations where event_id=event and member_id=new_id and status='confirmed') then
  select name into person from public.members where id=new_id;
  insert into club_private.chat_messages(id,channel_id,body,system) values(gen_random_uuid(),channel,coalesce(person,'A member')||' joined',true);
 end if;
 perform club_private.chat_touch(channel);
 return coalesce(new,old);
end;
$$;
create trigger chat_organiser_changed after insert or update or delete on club_private.event_organisers for each row execute function club_private.chat_organiser_changed();

create function club_private.chat_summary(channel uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'kind',c.kind,'eventId',c.event_id,
 'title',case c.kind when 'announcements' then 'Announcements' when 'event' then e.title else p.person->>'name' end,
 'imageUrl',e.image_url,'peer',p.person,'canPost',club_private.chat_can_post(c.id),
 'canModerate',club_private.member_role() in('admin','manager'),
 'canSeeReads',c.kind<>'announcements' or club_private.is_officer(),
 'cancelled',e.cancelled_at is not null,
 'preview',case when last.deleted_at is not null then 'Message deleted' else last.body end,
 'updatedAt',coalesce(last.created_at,c.created_at),
 'unread',(select count(*) from club_private.chat_messages m where m.channel_id=c.id and m.seq>coalesce(r.last_seq,0) and m.author_id is distinct from auth.uid() and not m.system and m.deleted_at is null))
 from club_private.chat_channels c left join public.events e on e.id=c.event_id
 left join club_private.chat_reads r on r.channel_id=c.id and r.member_id=auth.uid()
 left join lateral(select club_private.chat_person(case when c.member_a=auth.uid() then c.member_b else c.member_a end) person) p on c.kind='dm'
 left join lateral(select * from club_private.chat_messages m where m.channel_id=c.id order by seq desc limit 1) last on true
 where c.id=channel;
$$;
create function public.chat_list() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(s order by (s->>'kind'='announcements') desc,s->>'updatedAt' desc),'[]'::jsonb) from (
 select club_private.chat_summary(c.id) s from club_private.chat_channels c where club_private.chat_access(c.id)
 and (c.kind<>'dm' or exists(select 1 from club_private.chat_messages m where m.channel_id=c.id))
 ) x;
$$;
create function public.chat_preferences(open_to_anyone boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if club_private.student_identity() is null or not club_private.chat_active(auth.uid()) then raise exception 'Active membership required.' using errcode='42501'; end if;
 if open_to_anyone is not null then
 insert into club_private.chat_preferences(member_id,open_dms) values(auth.uid(),open_to_anyone) on conflict(member_id) do update set open_dms=excluded.open_dms;
 end if;
 return jsonb_build_object('openDms',coalesce((select open_dms from club_private.chat_preferences where member_id=auth.uid()),false));
end;
$$;
create function public.chat_dm_allowed(target_member uuid) returns boolean
language sql stable security definer set search_path='' as $$ select club_private.chat_can_dm(target_member); $$;
create function public.chat_open_dm(target_member uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare channel uuid;
begin
 if not club_private.chat_can_dm(target_member) then raise exception 'You can message members who share an event with you or accept messages from everyone.' using errcode='42501'; end if;
 insert into club_private.chat_channels(kind,member_a,member_b) values('dm',least(auth.uid(),target_member),greatest(auth.uid(),target_member)) on conflict(member_a,member_b) do nothing;
 select id into channel from club_private.chat_channels where member_a=least(auth.uid(),target_member) and member_b=greatest(auth.uid(),target_member);
 perform club_private.chat_touch(channel);
 return channel;
end;
$$;
create function public.chat_event(event_id uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare channel uuid;
begin
 select c.id into channel from club_private.chat_channels c where c.event_id=chat_event.event_id and club_private.chat_access(c.id);
 if channel is null then raise exception 'Register for this event to join its chat.' using errcode='42501'; end if;
 return channel;
end;
$$;
create function public.chat_people(search_query text default '',after_name text default null,after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if length(coalesce(search_query,''))>120 then raise exception 'Search is too long.'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (
 select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_can_dm(m.id)
 and position(lower(btrim(coalesce(search_query,''))) in lower(m.name))>0
 and (after_name is null or (m.name,m.id)>(after_name,after_id)) order by m.name,m.id limit 50) x),'[]'::jsonb);
end;
$$;
create function public.chat_history(channel uuid,before_seq bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare messages jsonb;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(item order by seq desc),'[]'::jsonb) into messages from (
 select m.seq,jsonb_build_object('id',m.id,'seq',m.seq,'author',club_private.chat_person(m.author_id),
 'body',case when m.deleted_at is null then m.body else '' end,'system',m.system,'createdAt',m.created_at,'deleted',m.deleted_at is not null,
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end) item
 from club_private.chat_messages m where m.channel_id=channel and (before_seq is null or m.seq<before_seq) order by m.seq desc limit 50) page;
 return jsonb_build_object('channel',club_private.chat_summary(channel),'messages',messages,
 'lastRead',coalesce((select last_seq from club_private.chat_reads where channel_id=channel and member_id=auth.uid()),0));
end;
$$;
create function public.chat_members(channel uuid,after_name text default null,after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c club_private.chat_channels;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select * into c from club_private.chat_channels where id=channel;
 if c.kind='announcements' then raise exception 'Member list unavailable.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (
 select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_active(m.id)
 and ((c.kind='event' and club_private.chat_event_member(c.event_id,m.id)) or (c.kind='dm' and m.id in(c.member_a,c.member_b)))
 and (after_name is null or (m.name,m.id)>(after_name,after_id)) order by m.name,m.id limit 50) x),'[]'::jsonb);
end;
$$;
create function public.chat_message_readers(message uuid,after_name text default null,after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m club_private.chat_messages; c club_private.chat_channels;
begin
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_access(m.channel_id) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select * into c from club_private.chat_channels where id=m.channel_id;
 if c.kind='announcements' and not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (
 select p.id,p.name,club_private.chat_person(p.id) person
 from club_private.chat_reads r join public.members p on p.id=r.member_id where r.channel_id=c.id and r.last_seq>=m.seq and p.id is distinct from m.author_id
 and (after_name is null or (p.name,p.id)>(after_name,after_id)) order by p.name,p.id limit 50) x),'[]'::jsonb);
end;
$$;
create function public.chat_send(channel uuid,message_id uuid,message_body text) returns void
language plpgsql security definer set search_path='' as $$
declare existing club_private.chat_messages;
begin
 perform 1 from club_private.chat_channels where id=channel for update;
 if not club_private.chat_can_post(channel) then raise exception 'You cannot post in this chat.' using errcode='42501'; end if;
 if message_id is null or length(btrim(coalesce(message_body,''))) not between 1 and 4000 then raise exception 'Messages must be between 1 and 4,000 characters.' using errcode='22023'; end if;
 select * into existing from club_private.chat_messages where id=message_id;
 if found then
 if existing.channel_id=channel and existing.author_id=auth.uid() and (existing.body=btrim(message_body) or existing.deleted_at is not null) then return; end if;
 raise exception 'Message ID already used.' using errcode='22023'; end if;
 insert into club_private.chat_messages(id,channel_id,author_id,body) values(message_id,channel,auth.uid(),btrim(message_body));
 perform club_private.chat_touch(channel);
end;
$$;
create function public.chat_mark_read(channel uuid,through_seq bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from club_private.chat_channels where id=channel for update;
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if not exists(select 1 from club_private.chat_messages where channel_id=channel and seq=through_seq) then return; end if;
 insert into club_private.chat_reads(channel_id,member_id,last_seq) values(channel,auth.uid(),through_seq)
 on conflict(channel_id,member_id) do update set last_seq=excluded.last_seq,read_at=now() where club_private.chat_reads.last_seq<excluded.last_seq;
 if found then perform club_private.chat_touch(channel); end if;
end;
$$;
create function public.chat_react(message uuid,reaction text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_access(m.channel_id) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if m.system or m.deleted_at is not null then raise exception 'Message unavailable.'; end if;
 if reaction is null or reaction not in ('❤️','👍','😂','🎉','😮','😢','🥾','🚗') or enabled is null then raise exception 'Invalid reaction.'; end if;
 if enabled then insert into club_private.chat_reactions values(message,auth.uid(),reaction) on conflict do nothing;
 else delete from club_private.chat_reactions where message_id=message and member_id=auth.uid() and emoji=reaction; end if;
 perform club_private.chat_touch(m.channel_id);
end;
$$;
create function public.chat_delete_message(message uuid) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 if not found or not club_private.chat_access(m.channel_id) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if m.system or (m.author_id is distinct from auth.uid() and club_private.member_role() not in('admin','manager')) then raise exception 'You cannot delete this message.' using errcode='42501'; end if;
 update club_private.chat_messages set body='',deleted_at=coalesce(deleted_at,now()),deleted_by=coalesce(deleted_by,auth.uid()) where id=message;
 delete from club_private.chat_reactions where message_id=message;
 perform club_private.chat_touch(m.channel_id);
end;
$$;
-- Explicit grants: no direct access to content tables or helper functions.
revoke all on function club_private.chat_active(uuid),club_private.chat_event_member(uuid,uuid),club_private.chat_access(uuid),club_private.chat_can_dm(uuid),club_private.chat_person(uuid),club_private.chat_can_post(uuid),club_private.chat_touch(uuid),club_private.chat_event_channel(uuid),club_private.chat_event_changed(),club_private.chat_registration_changed(),club_private.chat_organiser_changed(),club_private.chat_summary(uuid) from public,anon,authenticated;
grant execute on function club_private.chat_access(uuid) to authenticated;
revoke all on function public.chat_list(),public.chat_preferences(boolean),public.chat_dm_allowed(uuid),public.chat_open_dm(uuid),public.chat_event(uuid),public.chat_people(text,text,uuid),public.chat_history(uuid,bigint),public.chat_members(uuid,text,uuid),public.chat_message_readers(uuid,text,uuid),public.chat_send(uuid,uuid,text),public.chat_mark_read(uuid,bigint),public.chat_react(uuid,text,boolean),public.chat_delete_message(uuid) from public,anon,authenticated;
grant execute on function public.chat_list(),public.chat_preferences(boolean),public.chat_dm_allowed(uuid),public.chat_open_dm(uuid),public.chat_event(uuid),public.chat_people(text,text,uuid),public.chat_history(uuid,bigint),public.chat_members(uuid,text,uuid),public.chat_message_readers(uuid,text,uuid),public.chat_send(uuid,uuid,text),public.chat_mark_read(uuid,bigint),public.chat_react(uuid,text,boolean),public.chat_delete_message(uuid) to authenticated;
commit;
