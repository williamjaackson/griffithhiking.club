begin;
alter table club_private.chat_messages add column mention_ids uuid[] not null default '{}';
create table club_private.photo_assets (
 id uuid primary key,
 owner_id uuid references public.members(id) on delete set null,
 purpose text not null default 'chat' check(purpose='chat'),
 channel_id uuid references club_private.chat_channels(id) on delete set null,
 message_id uuid references club_private.chat_messages(id) on delete set null,
 object_prefix text not null unique,
 width integer not null check(width between 1 and 2048),
 height integer not null check(height between 1 and 2048),
 bytes integer not null check(bytes between 1 and 3145728),
 preview_bytes integer not null check(preview_bytes between 1 and 524288),
 position integer not null default 0,
 created_at timestamptz not null default now(),
 deleting_at timestamptz
);
create index photo_assets_message on club_private.photo_assets(message_id);
create index photo_assets_cleanup on club_private.photo_assets(created_at) where message_id is null;
create table club_private.chat_pins (
 message_id uuid primary key references club_private.chat_messages(id) on delete cascade,
 channel_id uuid not null references club_private.chat_channels(id) on delete cascade,
 pinned_by uuid references public.members(id) on delete set null,
 created_at timestamptz not null default now()
);
create index chat_pins_channel on club_private.chat_pins(channel_id,created_at desc);
alter table club_private.photo_assets enable row level security;
alter table club_private.chat_pins enable row level security;
revoke all on club_private.photo_assets,club_private.chat_pins from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('club-photos','club-photos',false,3145728,array['image/jpeg']);

create function club_private.photo_json(p club_private.photo_assets) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p.id,'path',p.object_prefix||'/image.jpg','previewPath',p.object_prefix||'/preview.jpg','width',p.width,'height',p.height);
$$;
create function club_private.photo_can_upload(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.photo_assets p where object_name in(p.object_prefix||'/image.jpg',p.object_prefix||'/preview.jpg') and p.owner_id=auth.uid() and p.message_id is null and p.deleting_at is null and p.created_at>now()-interval '24 hours' and club_private.chat_can_post(p.channel_id));
$$;
create function club_private.photo_can_read(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.photo_assets p where object_name in(p.object_prefix||'/image.jpg',p.object_prefix||'/preview.jpg') and p.deleting_at is null and club_private.chat_access(p.channel_id)
 and ((p.message_id is null and p.owner_id=auth.uid()) or exists(select 1 from club_private.chat_messages m where m.id=p.message_id and m.deleted_at is null)));
$$;
revoke all on function club_private.photo_json(club_private.photo_assets),club_private.photo_can_upload(text),club_private.photo_can_read(text) from public,anon,authenticated;
grant execute on function club_private.photo_can_upload(text),club_private.photo_can_read(text) to authenticated;
create policy club_photo_upload on storage.objects for insert to authenticated with check(bucket_id='club-photos' and club_private.photo_can_upload(name));
create policy club_photo_read on storage.objects for select to authenticated using(bucket_id='club-photos' and club_private.photo_can_read(name));
-- No update policy: published bytes cannot be replaced without a new photo ID.
create function public.chat_prepare_photo(photo_id uuid,channel uuid,pixel_width integer,pixel_height integer,file_bytes integer,thumbnail_bytes integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p club_private.photo_assets;
begin
 if not club_private.chat_can_post(channel) then raise exception 'You cannot post in this chat.' using errcode='42501'; end if;
 if photo_id is null or pixel_width is null or pixel_height is null or file_bytes is null or thumbnail_bytes is null or pixel_width not between 1 and 2048 or pixel_height not between 1 and 2048 or file_bytes not between 1 and 3145728 or thumbnail_bytes not between 1 and 524288 then raise exception 'Choose a smaller photo.' using errcode='22023'; end if;
 if (select count(*) from club_private.photo_assets where owner_id=auth.uid() and message_id is null and deleting_at is null)>100 then raise exception 'Finish your pending photo uploads first.' using errcode='22023'; end if;
 insert into club_private.photo_assets(id,owner_id,channel_id,object_prefix,width,height,bytes,preview_bytes) values(photo_id,auth.uid(),channel,auth.uid()||'/'||photo_id,pixel_width,pixel_height,file_bytes,thumbnail_bytes) on conflict(id) do nothing;
 select * into p from club_private.photo_assets where id=photo_id for update;
 if p.owner_id is distinct from auth.uid() or p.channel_id is distinct from channel or p.width<>pixel_width or p.height<>pixel_height or p.bytes<>file_bytes or p.preview_bytes<>thumbnail_bytes or p.deleting_at is not null then raise exception 'Photo upload unavailable.' using errcode='22023'; end if;
 return club_private.photo_json(p)||jsonb_build_object('attached',p.message_id is not null);
end;
$$;
create function club_private.chat_can_pin(channel uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.chat_access(channel) and (club_private.is_officer() or (club_private.member_role()='manager' and exists(select 1 from club_private.chat_channels where id=channel and kind<>'announcements')));
$$;
revoke all on function club_private.chat_can_pin(uuid) from public,anon,authenticated;
create function public.chat_pin(message uuid,pinned boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_can_pin(m.channel_id) then raise exception 'You cannot pin messages in this chat.' using errcode='42501'; end if;
 if pinned is null then raise exception 'Choose a pin setting.' using errcode='22023'; end if;
 if pinned then
 if m.system or m.deleted_at is not null or not club_private.chat_can_post(m.channel_id) then raise exception 'Message unavailable.' using errcode='22023'; end if;
 if not exists(select 1 from club_private.chat_pins where message_id=message) and (select count(*) from club_private.chat_pins where channel_id=m.channel_id)>=10 then raise exception 'Unpin a message first.' using errcode='22023'; end if;
 insert into club_private.chat_pins(message_id,channel_id,pinned_by) values(message,m.channel_id,auth.uid()) on conflict(message_id) do nothing;
 else delete from club_private.chat_pins where message_id=message; end if;
 perform club_private.chat_touch(m.channel_id);
end;
$$;
create function club_private.chat_mention_allowed(channel uuid,person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.chat_active(person) and exists(select 1 from club_private.chat_channels c where c.id=channel and (c.kind='announcements' or (c.kind='event' and club_private.chat_event_member(c.event_id,person)) or (c.kind='dm' and person in(c.member_a,c.member_b))));
$$;
create function public.chat_mention_people(channel uuid,search_query text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.chat_can_post(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_mention_allowed(channel,m.id) and position(lower(btrim(coalesce(search_query,''))) in lower(m.name))>0 order by m.name,m.id limit 20) x),'[]'::jsonb);
end;
$$;
revoke all on function club_private.chat_mention_allowed(uuid,uuid) from public,anon,authenticated;
create or replace function club_private.chat_summary(channel uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'kind',c.kind,'eventId',c.event_id,
 'title',case c.kind when 'announcements' then 'Announcements' when 'event' then e.title else p.person->>'name' end,
 'imageUrl',e.image_url,'peer',p.person,'canPost',club_private.chat_can_post(c.id),
 'canPin',club_private.chat_can_pin(channel),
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
 'pinned',exists(select 1 from club_private.chat_pins where message_id=m.id),
 'mentions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(club_private.chat_person(who)) from unnest(m.mention_ids) who where position('@'||(select name from public.members where id=who) in m.body)>0),'[]'::jsonb) end,
 'photos',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(club_private.photo_json(p) order by p.position) from club_private.photo_assets p where p.message_id=m.id and p.deleting_at is null),'[]'::jsonb) end,
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end);
$$;


create function public.chat_pinned(channel uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(club_private.chat_message_json(m) order by p.created_at desc) from club_private.chat_pins p join club_private.chat_messages m on m.id=p.message_id where p.channel_id=channel and not m.system and m.deleted_at is null),'[]'::jsonb);
end;
$$;
create or replace function public.chat_history(channel uuid,before_seq bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare messages jsonb;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(item order by seq desc),'[]'::jsonb) into messages from (
 select m.seq,club_private.chat_message_json(m) item from club_private.chat_messages m where m.channel_id=channel and (before_seq is null or m.seq<before_seq) order by m.seq desc limit 50) page;
 return jsonb_build_object('channel',club_private.chat_summary(channel)||jsonb_build_object('muted',coalesce((select muted from club_private.chat_settings where channel_id=channel and member_id=auth.uid()),false)),
 'messages',messages,'pinned',public.chat_pinned(channel),'lastRead',coalesce((select last_seq from club_private.chat_reads where channel_id=channel and member_id=auth.uid()),0));
end;
$$;

drop function public.chat_send(uuid,uuid,text,uuid,uuid);
create function public.chat_send(channel uuid,message_id uuid,message_body text,reply_to_message uuid default null,sender_id uuid default null,photo_ids uuid[] default '{}',mentioned_members uuid[] default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare existing club_private.chat_messages; body text:=btrim(coalesce(message_body,'')); mentions uuid[]:=coalesce(mentioned_members,'{}'); photos uuid[]:=coalesce(photo_ids,'{}'); p club_private.photo_assets;
begin
 perform 1 from club_private.chat_channels where id=channel for update;
 if sender_id is not null and sender_id is distinct from auth.uid() then raise exception 'Account changed.' using errcode='42501'; end if;
 if not club_private.chat_can_post(channel) then raise exception 'You cannot post in this chat.' using errcode='42501'; end if;
 if message_id is null or length(body)>4000 or (length(body)=0 and cardinality(photos)=0) or cardinality(photos)>4 or cardinality(mentions)>10 or cardinality(photos)<>(select count(distinct x) from unnest(photos) x) or cardinality(mentions)<>(select count(distinct x) from unnest(mentions) x) then raise exception 'Add a message or up to four photos.' using errcode='22023'; end if;
 select * into existing from club_private.chat_messages where id=message_id;
 if found then
 if existing.channel_id=channel and existing.author_id=auth.uid() and (existing.deleted_at is not null or (existing.body=body and existing.reply_to is not distinct from reply_to_message and existing.mention_ids=mentions and photos=coalesce((select array_agg(a.id order by a.position) from club_private.photo_assets a where a.message_id=existing.id),'{}'))) then return; end if;
 raise exception 'Message ID already used.' using errcode='22023'; end if;
 if reply_to_message is not null and not exists(select 1 from club_private.chat_messages where id=reply_to_message and channel_id=channel and not system and deleted_at is null) then raise exception 'The message you are replying to is no longer available.' using errcode='22023'; end if;
 if exists(select 1 from unnest(mentions) person where not club_private.chat_mention_allowed(channel,person) or position('@'||(select name from public.members where id=person) in body)=0) then raise exception 'A mentioned member is no longer in this chat.' using errcode='22023'; end if;
 perform 1 from club_private.photo_assets where id=any(photos) for update;
 if (select count(*) from club_private.photo_assets a where a.id=any(photos) and a.owner_id=auth.uid() and a.channel_id=channel and a.message_id is null and a.deleting_at is null)<>cardinality(photos) then raise exception 'Photo upload unavailable.' using errcode='22023'; end if;
 for p in select * from club_private.photo_assets where id=any(photos) loop
 if not exists(select 1 from storage.objects where bucket_id='club-photos' and name=p.object_prefix||'/image.jpg' and (metadata->>'size')::bigint=p.bytes and metadata->>'mimetype'='image/jpeg') or not exists(select 1 from storage.objects where bucket_id='club-photos' and name=p.object_prefix||'/preview.jpg' and (metadata->>'size')::bigint=p.preview_bytes and metadata->>'mimetype'='image/jpeg') then raise exception 'Photo upload is incomplete. Try again.' using errcode='40001'; end if;
 end loop;
 insert into club_private.chat_messages(id,channel_id,author_id,body,reply_to,mention_ids) values(message_id,channel,auth.uid(),body,reply_to_message,mentions);
 update club_private.photo_assets set message_id=chat_send.message_id,position=array_position(photos,id) where id=any(photos);
 perform club_private.chat_touch(channel);
end;
$$;
create or replace function club_private.chat_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare c club_private.chat_channels; recipient record; heading text;
begin
 if new.system or new.author_id is null then return new; end if;
 select * into c from club_private.chat_channels where id=new.channel_id;
 heading:=case c.kind when 'announcements' then 'Announcements' when 'event' then (select title from public.events where id=c.event_id) else (select name from public.members where id=new.author_id) end;
 for recipient in select id from public.members m where m.id<>new.author_id and club_private.chat_recipient(c.id,m.id)
 and not exists(select 1 from club_private.chat_settings where channel_id=c.id and member_id=m.id and muted)
 loop
 insert into club_private.push_jobs(dedupe_key,member_id,kind,audience,channel_id,message_id,title,body,expires_at)
 values('chat:'||new.id||':'||recipient.id,recipient.id,'chat_message','chat',c.id,new.id,heading,case when recipient.id=any(new.mention_ids) then 'Mentioned you' else 'New message' end,now()+interval '2 days') on conflict(dedupe_key) do nothing;
 end loop;
 return new;
end;
$$;

-- Cleanup marks assets before returning them, preventing a concurrent send from
-- attaching bytes that the worker is about to delete. Storage API deletes both
-- the object and metadata; deleting storage.objects in SQL would leak blobs.
create function public.claim_unused_photos() returns jsonb
language sql security definer set search_path='' as $$
 with due as (select p.id from club_private.photo_assets p where p.deleting_at is not null or p.channel_id is null or p.owner_id is null or (p.message_id is null and p.created_at<now()-interval '24 hours') or exists(select 1 from club_private.chat_messages m where m.id=p.message_id and m.deleted_at is not null) order by p.created_at limit 30 for update skip locked),
 claimed as (update club_private.photo_assets p set deleting_at=coalesce(p.deleting_at,now()) from due where p.id=due.id returning p.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'paths',jsonb_build_array(object_prefix||'/image.jpg',object_prefix||'/preview.jpg'))),'[]'::jsonb) from claimed;
$$;
create function public.finish_photo_cleanup(photo_ids uuid[]) returns void
language sql security definer set search_path='' as $$ delete from club_private.photo_assets where id=any(photo_ids) and deleting_at is not null; $$;
revoke all on function public.claim_unused_photos(),public.finish_photo_cleanup(uuid[]) from public,anon,authenticated;
grant execute on function public.claim_unused_photos(),public.finish_photo_cleanup(uuid[]) to service_role;
revoke all on function public.chat_prepare_photo(uuid,uuid,integer,integer,integer,integer),public.chat_pin(uuid,boolean),public.chat_mention_people(uuid,text),public.chat_pinned(uuid),public.chat_send(uuid,uuid,text,uuid,uuid,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.chat_prepare_photo(uuid,uuid,integer,integer,integer,integer),public.chat_pin(uuid,boolean),public.chat_mention_people(uuid,text),public.chat_pinned(uuid),public.chat_send(uuid,uuid,text,uuid,uuid,uuid[],uuid[]) to authenticated;
create or replace function public.chat_edit_message(message uuid,message_body text,expected_version timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages;
begin
 select * into m from club_private.chat_messages where id=message;
 perform 1 from club_private.chat_channels where id=m.channel_id for update;
 select * into m from club_private.chat_messages where id=message;
 if not found or not club_private.chat_can_post(m.channel_id) or m.author_id is distinct from auth.uid() or m.system then raise exception 'You can only edit your own messages.' using errcode='42501'; end if;
 if m.deleted_at is not null then raise exception 'Message unavailable.' using errcode='22023'; end if;
 if length(btrim(coalesce(message_body,'')))>4000 or (length(btrim(coalesce(message_body,'')))=0 and not exists(select 1 from club_private.photo_assets p where p.message_id=message)) then raise exception 'Messages must be between 1 and 4,000 characters.' using errcode='22023'; end if;
 if coalesce(m.edited_at,m.created_at) is distinct from expected_version then raise exception 'This message has changed. Reopen it and try again.' using errcode='40001'; end if;
 if m.body=btrim(message_body) then return; end if;
 update club_private.chat_messages set body=btrim(message_body),edited_at=clock_timestamp() where id=message;
 perform club_private.chat_touch(m.channel_id);
end;
$$;

create function club_private.chat_remove_deleted_pins() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.deleted_at is not null then delete from club_private.chat_pins where message_id=new.id; end if;
 return new;
end;
$$;
create trigger chat_remove_deleted_pins after update of deleted_at on club_private.chat_messages for each row execute function club_private.chat_remove_deleted_pins();
revoke all on function club_private.chat_remove_deleted_pins() from public,anon,authenticated;

commit;
