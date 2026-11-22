begin;
alter table club_private.chat_messages add column reply_to uuid references club_private.chat_messages(id) on delete set null;
alter table club_private.chat_messages add column edited_at timestamptz;
create table club_private.chat_settings (
 channel_id uuid not null references club_private.chat_channels(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 muted boolean not null default false,
 primary key(channel_id,member_id)
);
alter table club_private.chat_settings enable row level security;
revoke all on club_private.chat_settings from public,anon,authenticated;
create function club_private.chat_message_json(m club_private.chat_messages) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'seq',m.seq,'author',club_private.chat_person(m.author_id),
 'body',case when m.deleted_at is null then m.body else '' end,'system',m.system,'createdAt',m.created_at,'editedAt',m.edited_at,'deleted',m.deleted_at is not null,
 'reply',case when m.deleted_at is null then (select jsonb_build_object('id',r.id,'author',club_private.chat_person(r.author_id),'body',case when r.deleted_at is null then left(r.body,240) else '' end,'deleted',r.deleted_at is not null) from club_private.chat_messages r where r.id=m.reply_to and r.channel_id=m.channel_id) else null end,
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end);
$$;
create or replace function public.chat_history(channel uuid,before_seq bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare messages jsonb;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(item order by seq desc),'[]'::jsonb) into messages from (
 select m.seq,club_private.chat_message_json(m) item from club_private.chat_messages m where m.channel_id=channel and (before_seq is null or m.seq<before_seq) order by m.seq desc limit 50) page;
 return jsonb_build_object('channel',club_private.chat_summary(channel)||jsonb_build_object('muted',coalesce((select muted from club_private.chat_settings where channel_id=channel and member_id=auth.uid()),false)),
 'messages',messages,'lastRead',coalesce((select last_seq from club_private.chat_reads where channel_id=channel and member_id=auth.uid()),0));
end;
$$;
drop function public.chat_send(uuid,uuid,text);
create function public.chat_send(channel uuid,message_id uuid,message_body text,reply_to_message uuid default null,sender_id uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare existing club_private.chat_messages;
begin
 perform 1 from club_private.chat_channels where id=channel for update;
 if sender_id is not null and sender_id is distinct from auth.uid() then raise exception 'Account changed.' using errcode='42501'; end if;
 if not club_private.chat_can_post(channel) then raise exception 'You cannot post in this chat.' using errcode='42501'; end if;
 if message_id is null or length(btrim(coalesce(message_body,''))) not between 1 and 4000 then raise exception 'Messages must be between 1 and 4,000 characters.' using errcode='22023'; end if;
 select * into existing from club_private.chat_messages where id=message_id;
 if found then
 if existing.channel_id=channel and existing.author_id=auth.uid() and ((existing.body=btrim(message_body) and existing.reply_to is not distinct from reply_to_message) or existing.deleted_at is not null) then return; end if;
 raise exception 'Message ID already used.' using errcode='22023'; end if;
 if reply_to_message is not null and not exists(select 1 from club_private.chat_messages where id=reply_to_message and channel_id=channel and not system and deleted_at is null) then raise exception 'The message you are replying to is no longer available.' using errcode='22023'; end if;
 insert into club_private.chat_messages(id,channel_id,author_id,body,reply_to) values(message_id,channel,auth.uid(),btrim(message_body),reply_to_message);
 perform club_private.chat_touch(channel);
end;
$$;
create function public.chat_edit_message(message uuid,message_body text,expected_version timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_can_post(m.channel_id) or m.author_id is distinct from auth.uid() or m.system then raise exception 'You can only edit your own messages.' using errcode='42501'; end if;
 if m.deleted_at is not null then raise exception 'Message unavailable.' using errcode='22023'; end if;
 if length(btrim(coalesce(message_body,''))) not between 1 and 4000 then raise exception 'Messages must be between 1 and 4,000 characters.' using errcode='22023'; end if;
 if coalesce(m.edited_at,m.created_at) is distinct from expected_version then raise exception 'This message has changed. Reopen it and try again.' using errcode='40001'; end if;
 if m.body=btrim(message_body) then return; end if;
 update club_private.chat_messages set body=btrim(message_body),edited_at=clock_timestamp() where id=message;
 perform club_private.chat_touch(m.channel_id);
end;
$$;
create function public.chat_search(channel uuid,search_query text,before_seq bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if length(btrim(coalesce(search_query,''))) not between 2 and 120 then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(item order by seq desc) from (
 select m.seq,club_private.chat_message_json(m) item from club_private.chat_messages m where m.channel_id=channel and not m.system and m.deleted_at is null
 and position(lower(btrim(search_query)) in lower(m.body))>0 and (before_seq is null or m.seq<before_seq) order by m.seq desc limit 50) x),'[]'::jsonb);
end;
$$;
create function public.chat_mute(channel uuid,muted boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if muted is null then raise exception 'Choose a notification setting.' using errcode='22023'; end if;
 insert into club_private.chat_settings(channel_id,member_id,muted) values(channel,auth.uid(),muted) on conflict(channel_id,member_id) do update set muted=excluded.muted;
end;
$$;
revoke all on function club_private.chat_message_json(club_private.chat_messages) from public,anon,authenticated;
revoke all on function public.chat_send(uuid,uuid,text,uuid,uuid),public.chat_edit_message(uuid,text,timestamptz),public.chat_search(uuid,text,bigint),public.chat_mute(uuid,boolean) from public,anon,authenticated;
grant execute on function public.chat_send(uuid,uuid,text,uuid,uuid),public.chat_edit_message(uuid,text,timestamptz),public.chat_search(uuid,text,bigint),public.chat_mute(uuid,boolean) to authenticated;
commit;
