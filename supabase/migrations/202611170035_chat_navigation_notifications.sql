begin;
alter table club_private.chat_messages add column mention_everyone boolean not null default false;
alter table club_private.chat_settings add column mentions_only boolean not null default false;
alter table club_private.chat_settings add check(not (muted and mentions_only));
create function club_private.chat_has_everyone(body text) returns boolean
language sql immutable set search_path='' as $$ select coalesce(body ~ '(^|[[:space:]])@everyone($|[[:space:][:punct:]])',false); $$;
create function public.chat_notifications(channel uuid,mode text) returns void
language plpgsql security definer set search_path='' as $$
declare kind text;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select c.kind into kind from club_private.chat_channels c where c.id=channel;
 if mode is null or mode not in('all','mentions','muted') then raise exception 'Choose a notification setting.' using errcode='22023'; end if;
 if kind='announcements' and mode<>'all' then raise exception 'Announcements cannot be muted.' using errcode='22023'; end if;
 if kind='dm' and mode='mentions' then raise exception 'Mentions are only available in group chats.' using errcode='22023'; end if;
 insert into club_private.chat_settings(channel_id,member_id,muted,mentions_only) values(channel,auth.uid(),mode='muted',mode='mentions')
 on conflict(channel_id,member_id) do update set muted=excluded.muted,mentions_only=excluded.mentions_only;
end;
$$;
create or replace function public.chat_mute(channel uuid,muted boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if muted is null then raise exception 'Choose a notification setting.' using errcode='22023'; end if;
 perform public.chat_notifications(channel,case when muted then 'muted' else 'all' end);
end;
$$;


create or replace function club_private.chat_mention_allowed(channel uuid,person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.chat_active(person) and exists(select 1 from club_private.chat_channels c where c.id=channel and (c.kind='announcements' or (c.kind='event' and club_private.chat_event_member(c.event_id,person))));
$$;

create or replace function public.chat_mention_people(channel uuid,search_query text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.chat_can_post(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if exists(select 1 from club_private.chat_channels where id=channel and kind='dm') then raise exception 'Mentions are only available in group chats.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_mention_allowed(channel,m.id) and position(lower(btrim(coalesce(search_query,''))) in lower(m.name))>0 order by m.name,m.id limit 20) x),'[]'::jsonb);
end;
$$;

create or replace function club_private.chat_summary(channel uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'kind',c.kind,'eventId',c.event_id,
 'title',case c.kind when 'announcements' then 'Announcements' when 'event' then e.title else p.person->>'name' end,
 'imageUrl',e.image_url,'peer',p.person,'canPost',club_private.chat_can_post(c.id),
 'canPin',club_private.chat_can_pin(channel),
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

create or replace function club_private.chat_message_json(m club_private.chat_messages) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'seq',m.seq,'author',club_private.chat_person(m.author_id),
 'body',case when m.deleted_at is null then m.body else '' end,'system',m.system,'createdAt',m.created_at,'editedAt',m.edited_at,'deleted',m.deleted_at is not null,
 'reply',case when m.deleted_at is null then (select jsonb_build_object('id',r.id,'author',club_private.chat_person(r.author_id),'body',case when r.deleted_at is null then left(r.body,240) else '' end,'deleted',r.deleted_at is not null) from club_private.chat_messages r where r.id=m.reply_to and r.channel_id=m.channel_id) else null end,
 'reads',club_private.chat_read_summary(m),
 'mentionEveryone',m.deleted_at is null and m.mention_everyone and club_private.chat_has_everyone(m.body),
 'pinned',exists(select 1 from club_private.chat_pins where message_id=m.id),
 'mentions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(club_private.chat_person(who)) from unnest(m.mention_ids) who where position('@'||(select name from public.members where id=who) in m.body)>0),'[]'::jsonb) end,
 'photos',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(club_private.photo_json(p) order by p.position) from club_private.photo_assets p where p.message_id=m.id and p.deleting_at is null),'[]'::jsonb) end,
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end);
$$;

drop function public.chat_send(uuid,uuid,text,uuid,uuid,uuid[],uuid[]);

create function public.chat_send(channel uuid,message_id uuid,message_body text,reply_to_message uuid default null,sender_id uuid default null,photo_ids uuid[] default '{}',mentioned_members uuid[] default '{}',mention_everyone boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare existing club_private.chat_messages; body text:=btrim(coalesce(message_body,'')); mentions uuid[]:=coalesce(mentioned_members,'{}'); photos uuid[]:=coalesce(photo_ids,'{}'); everyone boolean:=coalesce(mention_everyone,false); p club_private.photo_assets;
begin
 perform 1 from club_private.chat_channels where id=channel for update;
 if sender_id is not null and sender_id is distinct from auth.uid() then raise exception 'Account changed.' using errcode='42501'; end if;
 if not club_private.chat_can_post(channel) then raise exception 'You cannot post in this chat.' using errcode='42501'; end if;
 if message_id is null or length(body)>4000 or (length(body)=0 and cardinality(photos)=0) or cardinality(photos)>4 or cardinality(mentions)>10 or cardinality(photos)<>(select count(distinct x) from unnest(photos) x) or cardinality(mentions)<>(select count(distinct x) from unnest(mentions) x) then raise exception 'Add a message or up to four photos.' using errcode='22023'; end if;
 select * into existing from club_private.chat_messages where id=message_id;
 if found then
 if existing.channel_id=channel and existing.author_id=auth.uid() and (existing.deleted_at is not null or (existing.body=body and existing.reply_to is not distinct from reply_to_message and existing.mention_ids=mentions and existing.mention_everyone=everyone and photos=coalesce((select array_agg(a.id order by a.position) from club_private.photo_assets a where a.message_id=existing.id),'{}'))) then return; end if;
 raise exception 'Message ID already used.' using errcode='22023'; end if;
 if (cardinality(mentions)>0 or everyone) and exists(select 1 from club_private.chat_channels where id=channel and kind='dm') then raise exception 'Mentions are only available in group chats.' using errcode='22023'; end if;
 if everyone and not club_private.chat_has_everyone(body) then raise exception 'Include @everyone in the message.' using errcode='22023'; end if;
 if reply_to_message is not null and not exists(select 1 from club_private.chat_messages where id=reply_to_message and channel_id=channel and not system and deleted_at is null) then raise exception 'The message you are replying to is no longer available.' using errcode='22023'; end if;
 if exists(select 1 from unnest(mentions) person where not club_private.chat_mention_allowed(channel,person) or position('@'||(select name from public.members where id=person) in body)=0) then raise exception 'A mentioned member is no longer in this chat.' using errcode='22023'; end if;
 perform 1 from club_private.photo_assets where id=any(photos) for update;
 if (select count(*) from club_private.photo_assets a where a.id=any(photos) and a.owner_id=auth.uid() and a.channel_id=channel and a.message_id is null and a.deleting_at is null)<>cardinality(photos) then raise exception 'Photo upload unavailable.' using errcode='22023'; end if;
 for p in select * from club_private.photo_assets where id=any(photos) loop
 if not exists(select 1 from storage.objects where bucket_id='club-photos' and name=p.object_prefix||'/image.jpg' and (metadata->>'size')::bigint=p.bytes and metadata->>'mimetype'='image/jpeg') or not exists(select 1 from storage.objects where bucket_id='club-photos' and name=p.object_prefix||'/preview.jpg' and (metadata->>'size')::bigint=p.preview_bytes and metadata->>'mimetype'='image/jpeg') then raise exception 'Photo upload is incomplete. Try again.' using errcode='40001'; end if;
 end loop;
 insert into club_private.chat_messages(id,channel_id,author_id,body,reply_to,mention_ids,mention_everyone) values(message_id,channel,auth.uid(),body,reply_to_message,mentions,everyone);
 update club_private.photo_assets set message_id=chat_send.message_id,position=array_position(photos,id) where id=any(photos);
 perform club_private.chat_touch(channel);
end;
$$;

create function club_private.chat_notification_allowed(message uuid,recipient uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.chat_messages m left join club_private.chat_settings s on s.channel_id=m.channel_id and s.member_id=recipient
 where m.id=message and m.deleted_at is null and not coalesce(s.muted,false) and
 (not coalesce(s.mentions_only,false) or (m.mention_everyone and club_private.chat_has_everyone(m.body)) or
 (recipient=any(m.mention_ids) and position('@'||(select name from public.members where id=recipient) in m.body)>0)));
$$;

create or replace function club_private.chat_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare c club_private.chat_channels; recipient record; heading text;
begin
 if new.system or new.author_id is null then return new; end if;
 select * into c from club_private.chat_channels where id=new.channel_id;
 heading:=case c.kind when 'announcements' then 'Announcements' when 'event' then (select title from public.events where id=c.event_id) else (select name from public.members where id=new.author_id) end;
 for recipient in select id from public.members m where m.id<>new.author_id and club_private.chat_recipient(c.id,m.id)
 and club_private.chat_notification_allowed(new.id,m.id)
 loop
 insert into club_private.push_jobs(dedupe_key,member_id,kind,audience,channel_id,message_id,title,body,expires_at)
 values('chat:'||new.id||':'||recipient.id,recipient.id,'chat_message','chat',c.id,new.id,heading,case when new.mention_everyone then 'Mentioned everyone' when recipient.id=any(new.mention_ids) then 'Mentioned you' else 'New message' end,now()+interval '2 days') on conflict(dedupe_key) do nothing;
 end loop;
 return new;
end;
$$;

create or replace function club_private.push_job_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select case when job.kind<>'chat_message' then club_private.event_push_job_relevant(job)
 else job.expires_at>now() and club_private.chat_recipient(job.channel_id,job.member_id)
 and club_private.chat_notification_allowed(job.message_id,job.member_id)
 and exists(select 1 from club_private.chat_messages m where m.id=job.message_id and m.deleted_at is null and not m.system
 and not exists(select 1 from club_private.chat_reads r where r.channel_id=job.channel_id and r.member_id=job.member_id and r.last_seq>=m.seq)) end;
$$;

create function public.chat_message_window(channel uuid,target_message uuid default null,after_seq bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare anchor bigint; rows jsonb; top_seq bigint; bottom_seq bigint;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 if (target_message is null)=(after_seq is null) then raise exception 'Choose a message position.' using errcode='22023'; end if;
 if target_message is not null then
 select m.seq into anchor from club_private.chat_messages m where m.id=target_message and m.channel_id=channel and not m.system;
 if not found then raise exception 'Message unavailable.' using errcode='22023'; end if;
 select jsonb_agg(club_private.chat_message_json(m) order by m.seq desc),max(m.seq),min(m.seq) into rows,top_seq,bottom_seq from
 ((select * from club_private.chat_messages where channel_id=channel and seq<=anchor order by seq desc limit 26)
 union all (select * from club_private.chat_messages where channel_id=channel and seq>anchor order by seq limit 24)) m;
 else
 select jsonb_agg(club_private.chat_message_json(m) order by m.seq desc),max(m.seq),min(m.seq) into rows,top_seq,bottom_seq from
 (select * from club_private.chat_messages where channel_id=channel and seq>after_seq order by seq limit 50) m;
 end if;
 return jsonb_build_object('channel',club_private.chat_summary(channel)||jsonb_build_object('muted',coalesce((select muted from club_private.chat_settings where channel_id=channel and member_id=auth.uid()),false)),
 'messages',coalesce(rows,'[]'::jsonb),'pinned',public.chat_pinned(channel),'lastRead',coalesce((select last_seq from club_private.chat_reads where channel_id=channel and member_id=auth.uid()),0),
 'hasOlder',exists(select 1 from club_private.chat_messages where channel_id=channel and seq<bottom_seq),
 'hasNewer',exists(select 1 from club_private.chat_messages where channel_id=channel and seq>coalesce(top_seq,after_seq)));
end;
$$;
revoke all on function club_private.chat_has_everyone(text),club_private.chat_notification_allowed(uuid,uuid) from public,anon,authenticated;
revoke all on function public.chat_notifications(uuid,text),public.chat_message_window(uuid,uuid,bigint),public.chat_send(uuid,uuid,text,uuid,uuid,uuid[],uuid[],boolean) from public,anon,authenticated;
grant execute on function public.chat_notifications(uuid,text),public.chat_message_window(uuid,uuid,bigint),public.chat_send(uuid,uuid,text,uuid,uuid,uuid[],uuid[],boolean) to authenticated;
commit;
