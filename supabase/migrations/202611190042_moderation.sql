begin;

create table club_private.moderation_cases (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('message','gallery','chat_upload','gallery_upload')),
 message_id uuid references club_private.chat_messages on delete cascade,
 asset_id uuid references club_private.photo_assets on delete cascade,
 gallery_id uuid references club_private.gallery_photos on delete cascade,
 reporter uuid references public.members on delete set null,
 reason text not null,
 excerpt text,
 created_at timestamptz not null default now(),
 decision text,
 decided_by uuid references public.members on delete set null,
 closed_at timestamptz,
 check(num_nonnulls(message_id,asset_id,gallery_id)=1)
);
create unique index moderation_report_message on club_private.moderation_cases(message_id,reporter) where closed_at is null;
create unique index moderation_report_gallery on club_private.moderation_cases(gallery_id,reporter) where closed_at is null;
create unique index moderation_review_asset on club_private.moderation_cases(asset_id) where kind='chat_upload';
create unique index moderation_review_gallery on club_private.moderation_cases(gallery_id) where kind='gallery_upload';
create index moderation_open on club_private.moderation_cases(created_at) where closed_at is null;

create table club_private.dm_blocks (
 owner_id uuid references public.members on delete cascade,
 target_id uuid references public.members on delete cascade,
 primary key(owner_id,target_id), check(owner_id<>target_id)
);
-- A deleted and recreated club account still has the same verified university identity.
create table club_private.community_suspensions (
 id uuid primary key default gen_random_uuid(),
 azure_oid uuid not null unique,
 name text not null,
 created_at timestamptz not null default now(),
 decided_by uuid references public.members on delete set null
);
alter table club_private.moderation_cases enable row level security;
alter table club_private.dm_blocks enable row level security;
alter table club_private.community_suspensions enable row level security;
revoke all on club_private.moderation_cases,club_private.dm_blocks,club_private.community_suspensions from public,anon,authenticated;

create function club_private.member_suspended(person uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.identities i join club_private.community_suspensions s
 on s.azure_oid::text=lower(i.identity_data->'custom_claims'->>'oid')
 where i.user_id=person and i.provider='azure');
$$;
create or replace function club_private.student_identity() returns jsonb
language sql stable security definer set search_path = '' as $$
  select i.identity_data from auth.identities i
  where not club_private.member_suspended(auth.uid()) and i.user_id = (select auth.uid()) and i.provider = 'azure'
    and i.identity_data->>'iss' = 'https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
    and i.identity_data->'custom_claims'->>'tid' = '5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
    and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$'
  limit 1;
$$;
create or replace function club_private.chat_active(who uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not club_private.member_suspended(who) and exists(select 1 from public.members where id=who and status='active' and (valid_until is null or valid_until >= (now() at time zone 'Australia/Brisbane')::date));
$$;
create or replace function club_private.chat_can_dm(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from club_private.dm_blocks where (owner_id,target_id) in ((auth.uid(),target),(target,auth.uid())))
 and target<>auth.uid() and club_private.student_identity() is not null and club_private.chat_active(auth.uid()) and club_private.chat_active(target) and (
 club_private.is_officer()
 or exists(select 1 from club_private.chat_preferences where member_id=target and open_dms)
 or exists(select 1 from club_private.chat_channels c where c.kind='dm' and c.member_a=least(auth.uid(),target) and c.member_b=greatest(auth.uid(),target) and exists(select 1 from club_private.chat_messages m where m.channel_id=c.id and not m.system))
 or exists(select 1 from public.events e where e.published and club_private.chat_event_member(e.id,auth.uid()) and club_private.chat_event_member(e.id,target)));
$$;
create function public.dm_block(target uuid, blocked boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if club_private.student_identity() is null or not club_private.chat_active(auth.uid()) or target=auth.uid() or blocked is null or not exists(select 1 from public.members where id=target)
 then raise exception 'Member unavailable.' using errcode='42501'; end if;
 if blocked then
  insert into club_private.dm_blocks values(auth.uid(),target) on conflict do nothing;
 else
  delete from club_private.dm_blocks where owner_id=auth.uid() and target_id=target;
 end if;
 perform club_private.chat_touch(id) from club_private.chat_channels where kind='dm' and member_a=least(target,auth.uid()) and member_b=greatest(target,auth.uid());
end;
$$;
create function public.my_dm_blocks() returns table(id uuid,name text)
language sql stable security definer set search_path='' as $$
 select m.id,m.name from club_private.dm_blocks b join public.members m on m.id=b.target_id where b.owner_id=auth.uid() and club_private.student_identity() is not null order by m.name,m.id;
$$;

-- Text is checked on inserts and edits, including calls from older app versions.
create table club_private.chat_filter_rules (
 category text primary key,
 pattern text not null
);
alter table club_private.chat_filter_rules enable row level security;
revoke all on club_private.chat_filter_rules from public,anon,authenticated;
insert into club_private.chat_filter_rules(category,pattern) values
 ('Threats', $rule$\m((i will|i ll|i am going to|i m going to|im going to) (kill|rape|murder) (you|your family)|you (should|deserve to) (die|be raped)|kill yourself)\M$rule$),
 ('Sexual coercion', $rule$\m(send (me )?(nudes|naked pictures) or|leak your (nudes|naked pictures)|revenge porn)\M$rule$),
 ('Hate', $rule$\m(heil hitler|white power|gas the jews|nigg(er|ers)|faggot(s)?)\M$rule$);

create or replace function club_private.filter_chat_text() returns trigger
language plpgsql security definer set search_path='' as $$
declare normalized text;
begin
 if new.system or new.deleted_at is not null then return new; end if;
 normalized:=translate(lower(normalize(new.body,NFKC)),U&'\200B\200C\200D\2060\FEFF','');
 normalized:=regexp_replace(translate(normalized,'013457','oieast'),'[[:space:][:punct:]]+', ' ', 'g');
 if exists(select 1 from club_private.chat_filter_rules r where normalized ~ r.pattern) then
  raise exception 'Please reword this message. Threats, harassment and hate speech are not allowed.' using errcode='22023';
 end if;
 return new;
end;
$$;
create trigger filter_chat_text before insert or update of body on club_private.chat_messages for each row execute function club_private.filter_chat_text();

alter table club_private.photo_assets add column review_required boolean not null default false;
alter table club_private.photo_assets alter column review_required set default true;
update club_private.photo_assets set review_required=true where message_id is null;
alter table club_private.gallery_photos add column submitted_at timestamptz;

create function club_private.queue_chat_photo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into club_private.moderation_cases(kind,asset_id,reason) values('chat_upload',new.id,'Chat photo');
 return new;
end;
$$;
create trigger queue_chat_photo after update of message_id on club_private.photo_assets for each row
 when(old.message_id is null and new.message_id is not null and new.review_required)
 execute function club_private.queue_chat_photo();
create or replace function public.gallery_publish(photo uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos;
begin
 select * into p from club_private.gallery_photos where id=photo for update;
 if not found or p.owner_id is distinct from auth.uid() or not club_private.gallery_access(p.event_id) or p.deleting_at is not null then raise exception 'Photo upload unavailable.' using errcode='42501'; end if;
 if p.published_at is not null or p.submitted_at is not null then return; end if;
 if p.created_at<=now()-interval '24 hours' then raise exception 'Choose the photo again.' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects where bucket_id='event-gallery' and name=p.original_path and (metadata->>'size')::bigint=p.bytes and metadata->>'mimetype'=p.mime_type)
 or not exists(select 1 from storage.objects where bucket_id='event-gallery' and name=p.preview_path and (metadata->>'size')::bigint=p.preview_bytes and metadata->>'mimetype'='image/jpeg') then raise exception 'Photo upload is incomplete. Try again.' using errcode='40001'; end if;
 update club_private.gallery_photos set submitted_at=clock_timestamp() where id=photo;
 insert into club_private.moderation_cases(kind,gallery_id,reason) values('gallery_upload',photo,'Album photo');
end;
$$;
create or replace function public.claim_unused_gallery_photos() returns jsonb
language sql security definer set search_path='' as $$
 with due as(select id from club_private.gallery_photos where deleting_at is not null or owner_id is null or event_id is null or (published_at is null and submitted_at is null and created_at<now()-interval '24 hours') order by created_at limit 30 for update skip locked),
 claimed as(update club_private.gallery_photos p set deleting_at=coalesce(p.deleting_at,now()) from due where p.id=due.id returning p.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'paths',jsonb_build_array(original_path,preview_path))),'[]'::jsonb) from claimed;
$$;
create or replace function public.gallery_prepare(photo uuid,event uuid,file_name text,mime text,file_bytes bigint,thumbnail_bytes integer,pixel_width integer,pixel_height integer,captured_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos; extension text; safe_name text;
begin
 if not club_private.gallery_access(event) then raise exception 'Album unavailable.' using errcode='42501'; end if;
 extension:=case mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/heic' then 'heic' when 'image/heif' then 'heif' when 'image/webp' then 'webp' when 'image/gif' then 'gif' when 'image/avif' then 'avif' end;
 if captured_at is not null and (not isfinite(captured_at) or captured_at<'1900-01-01'::timestamptz or captured_at>='3000-01-01'::timestamptz) then raise exception 'Invalid photo capture date.' using errcode='22023'; end if;
 if photo is null or extension is null or file_bytes is null or file_bytes not between 1 and 52428800 or thumbnail_bytes is null or thumbnail_bytes not between 1 and 2097152 or pixel_width is null or pixel_height is null or pixel_width not between 1 and 65535 or pixel_height not between 1 and 65535 then raise exception 'Choose a supported photo under 50 MB.' using errcode='22023'; end if;
 safe_name:=left(regexp_replace(coalesce(nullif(btrim(file_name),''),'photo.'||extension),'[[:cntrl:]/\\]','_','g'),180);
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,38));
 if (select count(*) from club_private.gallery_photos where owner_id=auth.uid() and published_at is null and submitted_at is null and deleting_at is null)>100 then raise exception 'Finish your pending uploads first.' using errcode='22023'; end if;
 insert into club_private.gallery_photos(id,event_id,owner_id,original_path,preview_path,filename,mime_type,bytes,preview_bytes,width,height,taken_at)
 values(photo,event,auth.uid(),auth.uid()||'/'||photo||'/original.'||extension,auth.uid()||'/'||photo||'/preview.jpg',safe_name,mime,file_bytes,thumbnail_bytes,pixel_width,pixel_height,captured_at) on conflict(id) do nothing;
 select * into p from club_private.gallery_photos where id=photo for update;
 if p.owner_id is distinct from auth.uid() or p.event_id is distinct from event or p.deleting_at is not null or p.bytes<>file_bytes or p.preview_bytes<>thumbnail_bytes or p.mime_type<>mime or p.width<>pixel_width or p.height<>pixel_height or p.taken_at is distinct from captured_at or (p.submitted_at is null and p.published_at is null and p.created_at<=now()-interval '24 hours') then raise exception 'Photo upload unavailable. Choose the photo again.' using errcode='22023'; end if;
 return club_private.gallery_photo_json(p)||jsonb_build_object('published',p.published_at is not null or p.submitted_at is not null);
end;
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
 'photoPending',m.deleted_at is null and exists(select 1 from club_private.photo_assets a where a.message_id=m.id and a.review_required and a.deleting_at is null),
 'photos',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(club_private.photo_json(p) order by p.position) from club_private.photo_assets p where p.message_id=m.id and not p.review_required and p.deleting_at is null),'[]'::jsonb) end,
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end);
$$;
create or replace function club_private.photo_can_read(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.photo_assets p where object_name in(p.object_prefix||'/image.jpg',p.object_prefix||'/preview.jpg') and p.deleting_at is null and (not p.review_required or p.owner_id=auth.uid()) and club_private.chat_access(p.channel_id)
 and ((p.message_id is null and p.owner_id=auth.uid()) or exists(select 1 from club_private.chat_messages m where m.id=p.message_id and m.deleted_at is null)));
$$;
-- A report reveals only the selected content to admins, even for a private DM.
create function public.report_content(content_kind text, target uuid, reason text) returns void
language plpgsql security definer set search_path='' as $$
declare m club_private.chat_messages; p club_private.gallery_photos;
begin
 if reason is null or reason not in ('Harassment or bullying','Hate or threats','Sexual or graphic content','Privacy or safety','Spam or other abuse') then
  raise exception 'Choose a report reason.' using errcode='22023';
 end if;
 if content_kind='message' then
  select * into m from club_private.chat_messages where id=target for share;
  if not found or m.system or m.deleted_at is not null or m.author_id=auth.uid() or not club_private.chat_access(m.channel_id) then
   raise exception 'Message unavailable.' using errcode='42501'; end if;
  insert into club_private.moderation_cases(kind,message_id,reporter,reason,excerpt)
   values('message',m.id,auth.uid(),reason,m.body) on conflict do nothing;
 elsif content_kind='gallery' then
  select * into p from club_private.gallery_photos where id=target for share;
  if not found or p.owner_id=auth.uid() or p.published_at is null or p.deleting_at is not null or not club_private.gallery_access(p.event_id) then
   raise exception 'Photo unavailable.' using errcode='42501'; end if;
  insert into club_private.moderation_cases(kind,gallery_id,reporter,reason)
   values('gallery',p.id,auth.uid(),reason) on conflict do nothing;
 else raise exception 'Unknown content.' using errcode='22023'; end if;
end;
$$;

-- Both the submitted original and the separately uploaded thumbnail must pass review.
create view club_private.moderation_media with (security_invoker=true) as
 select c.id case_id,'club-photos' bucket,p.object_prefix||'/image.jpg' original,p.object_prefix||'/preview.jpg' preview
 from club_private.moderation_cases c join club_private.photo_assets p on p.id=c.asset_id or p.message_id=c.message_id
 join club_private.chat_messages m on m.id=p.message_id
 where c.closed_at is null and p.deleting_at is null and m.deleted_at is null
 union all
 select c.id,'event-gallery',p.original_path,p.preview_path
 from club_private.moderation_cases c join club_private.gallery_photos p on p.id=c.gallery_id
 where c.closed_at is null and p.deleting_at is null;
revoke all on club_private.moderation_media from public,anon,authenticated;
create function club_private.moderation_can_read(bucket text,path text) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.is_officer() and exists(select 1 from club_private.moderation_media media
 where media.bucket=$1 and $2 in(media.original,media.preview));
$$;
create policy read_moderation_evidence on storage.objects for select to authenticated
 using(bucket_id in ('club-photos','event-gallery') and club_private.moderation_can_read(bucket_id,name));

create function public.moderation_queue() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 return jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(row) order by row.priority,row."createdAt",row.id) from (
  select c.id,c.kind,c.reason,c.excerpt,c.created_at "createdAt",u.name author,
    case when c.reporter is not null or c.kind in ('message','gallery') then 0 else 1 end priority,
    coalesce((select jsonb_agg(jsonb_build_object('bucket',media.bucket,'original',media.original,'preview',media.preview))
              from club_private.moderation_media media where media.case_id=c.id),'[]') media
  from club_private.moderation_cases c left join club_private.chat_messages m on m.id=c.message_id
  left join club_private.photo_assets a on a.id=c.asset_id left join club_private.gallery_photos p on p.id=c.gallery_id
  left join public.members u on u.id=coalesce(m.author_id,a.owner_id,p.owner_id)
  where c.closed_at is null order by priority,c.created_at,c.id limit 30
 ) row),'[]'),'suspensions',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id)
 from club_private.community_suspensions),'[]'));
end;
$$;
create function public.moderation_decide(case_id uuid, action text) returns void
language plpgsql security definer set search_path='' as $$
declare c club_private.moderation_cases; m club_private.chat_messages; p club_private.gallery_photos; a club_private.photo_assets;
 author uuid; identity_oid uuid;
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 -- Two admins reviewing separate reports on the same item must see one decision.
 perform pg_advisory_xact_lock(421901);
 select * into c from club_private.moderation_cases where id=case_id for update;
 if not found or c.closed_at is not null then raise exception 'Already reviewed. Refresh the queue.' using errcode='40001'; end if;
 if action is null or action not in ('approve','dismiss','remove','suspend') or
 (action='approve' and c.kind not in ('gallery_upload','chat_upload')) or
 (action='dismiss' and c.kind not in ('gallery','message'))
 then raise exception 'Invalid moderation action.' using errcode='22023'; end if;
 if c.asset_id is not null then select * into a from club_private.photo_assets where id=c.asset_id for update; end if;
 if c.message_id is not null or a.message_id is not null then
  select * into m from club_private.chat_messages where id=coalesce(c.message_id,a.message_id) for update;
 end if;
 if c.gallery_id is not null then select * into p from club_private.gallery_photos where id=c.gallery_id for update; end if;
 author:=coalesce(m.author_id,p.owner_id,a.owner_id);
 if action='suspend' then
  if author=auth.uid() or exists(select 1 from club_private.officers where user_id=author) then raise exception 'Cannot suspend an admin.' using errcode='42501'; end if;
  select (identity_data->'custom_claims'->>'oid')::uuid into identity_oid from auth.identities where user_id=author and provider='azure' limit 1;
  if identity_oid is null then raise exception 'Account no longer available.' using errcode='22023'; end if;
  insert into club_private.community_suspensions(azure_oid,name,decided_by)
   select identity_oid,name,auth.uid() from public.members where id=author on conflict(azure_oid) do nothing;
 end if;
 if action='approve' then
  if c.kind='chat_upload' then
   if a.deleting_at is not null or m.deleted_at is not null then raise exception 'Photo removed.' using errcode='22023'; end if;
   update club_private.photo_assets set review_required=false where id=a.id;
  else
   if p.deleting_at is not null or p.event_id is null or p.owner_id is null then raise exception 'Photo removed.' using errcode='22023'; end if;
   perform 1 from public.events where id=p.event_id for update;
   update club_private.gallery_photos set published_at=clock_timestamp(),publication_order=nextval('club_private.gallery_publication_seq') where id=p.id and published_at is null;
  end if;
 elsif action in ('remove','suspend') then
  if c.gallery_id is not null then update club_private.gallery_photos set deleting_at=coalesce(deleting_at,now()) where id=p.id;
  elsif c.asset_id is not null then
   update club_private.photo_assets set deleting_at=now() where id=a.id;
  end if;
  if c.message_id is not null or (c.asset_id is not null and m.body='' and not exists(select 1 from club_private.photo_assets where message_id=m.id and deleting_at is null)) then
   update club_private.chat_messages set body='',deleted_at=coalesce(deleted_at,now()),deleted_by=coalesce(deleted_by,auth.uid()) where id=m.id;
   delete from club_private.chat_reactions where message_id=m.id;
  end if;
 end if;
 update club_private.moderation_cases set closed_at=now(),decision=action,decided_by=auth.uid(),excerpt=null
 where (id=c.id or (closed_at is null and (action in ('remove','suspend') and
  (gallery_id=c.gallery_id or message_id=c.message_id or asset_id in(select id from club_private.photo_assets where message_id=c.message_id)))));
 if m.channel_id is not null then perform club_private.chat_touch(m.channel_id); end if;
end;
$$;
create function public.moderation_restore(suspension uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 delete from club_private.community_suspensions where id=suspension;
end;
$$;
revoke all on function club_private.member_suspended(uuid),club_private.filter_chat_text(),club_private.queue_chat_photo(),club_private.moderation_can_read(text,text) from public,anon,authenticated;
grant execute on function club_private.moderation_can_read(text,text) to authenticated;
revoke all on function public.my_dm_blocks(),public.dm_block(uuid,boolean),public.report_content(text,uuid,text),public.moderation_queue(),public.moderation_decide(uuid,text),public.moderation_restore(uuid) from public,anon,authenticated;
grant execute on function public.my_dm_blocks(),public.dm_block(uuid,boolean),public.report_content(text,uuid,text),public.moderation_queue(),public.moderation_decide(uuid,text),public.moderation_restore(uuid) to authenticated;
-- Notify the committee without placing member content in notifications.
alter table club_private.push_jobs drop constraint push_jobs_kind_check, drop constraint push_jobs_check;
alter table club_private.push_jobs add constraint push_jobs_kind_check check(kind in
 ('event_published','registration_approved','application_declined','registration_removed','event_changed','event_cancelled','event_reminder','draft_created','chat_message','gallery_photos','gallery_contribution_reminder','moderation_needed'));
alter table club_private.push_jobs add constraint push_jobs_check check(
 (kind='moderation_needed' and audience='admin' and event_id is null and message_id is null) or
 (kind='chat_message' and channel_id is not null and message_id is not null and audience='chat') or
 (kind not in ('moderation_needed','chat_message') and event_id is not null and event_date is not null));
create function club_private.alert_moderators() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into club_private.push_jobs(dedupe_key,member_id,kind,audience,title,body,expires_at)
 select 'moderation:'||category||':'||floor(extract(epoch from now())/900)::text||':'||o.user_id,o.user_id,'moderation_needed','admin',
 'Content review',case category when 'report' then 'A member reported content.' else 'New photos need review.' end,now()+interval '1 day'
 from club_private.officers o cross join (select case when new.kind in ('message','gallery') then 'report' else 'upload' end category) scope
 where club_private.chat_active(o.user_id) on conflict do nothing;
 return new;
end;
$$;
create trigger alert_moderators after insert on club_private.moderation_cases for each row execute function club_private.alert_moderators();
revoke all on function club_private.alert_moderators() from public,anon,authenticated;
create or replace function club_private.push_item_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select case when club_private.member_suspended(job.member_id) then false
 when job.kind='moderation_needed' then job.expires_at>now() and exists(select 1 from club_private.officers o where o.user_id=job.member_id)
  and exists(select 1 from club_private.moderation_cases where closed_at is null)
 when job.kind='chat_message' then job.expires_at>now() and club_private.chat_recipient(job.channel_id,job.member_id)
  and club_private.chat_notification_allowed(job.message_id,job.member_id)
  and not exists(select 1 from club_private.chat_channels ch join club_private.dm_blocks b
   on (b.owner_id,b.target_id) in ((ch.member_a,ch.member_b),(ch.member_b,ch.member_a)) where ch.id=job.channel_id and ch.kind='dm')
  and exists(select 1 from club_private.chat_messages m where m.id=job.message_id and m.deleted_at is null and not m.system
  and not exists(select 1 from club_private.chat_reads r where r.channel_id=job.channel_id and r.member_id=job.member_id and r.last_seq>=m.seq))
 when job.kind='gallery_photos' then job.expires_at>now() and club_private.gallery_notification_recipient(job.event_id,job.member_id)
  and not exists(select 1 from club_private.push_jobs reminder join public.events e on e.id=reminder.event_id
   where reminder.kind='gallery_contribution_reminder' and reminder.event_id=job.event_id and reminder.member_id=job.member_id
   and reminder.created_at>now()-interval '6 hours' and reminder.expires_at>now() and coalesce(e.end_date,e.start_date)=reminder.event_date
   and not exists(select 1 from club_private.gallery_activity a where a.event_id=job.event_id and a.member_id=job.member_id and a.contributed_at is not null))
  and exists(select 1 from club_private.gallery_photos p where p.id=job.photo_id and p.published_at is not null and p.deleting_at is null
   and p.publication_order>coalesce((select seen_seq from club_private.gallery_activity where event_id=job.event_id and member_id=job.member_id),0))
 when job.kind='gallery_contribution_reminder' then job.expires_at>now() and club_private.gallery_notification_recipient(job.event_id,job.member_id)
  and exists(select 1 from public.events e where e.id=job.event_id and coalesce(e.end_date,e.start_date)=job.event_date)
  and not exists(select 1 from club_private.gallery_activity a where a.event_id=job.event_id and a.member_id=job.member_id and a.contributed_at is not null)
 else club_private.event_push_job_relevant(job) end;
$$;
create or replace function public.app_account() returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object(
   'suspended',club_private.member_suspended(auth.uid()),
   'eligible', club_private.student_identity() is not null,
   'suggested_name', nullif(btrim(club_private.student_identity()->>'full_name'), ''),
   'is_officer', club_private.is_officer(),
   'role', club_private.member_role(),
   'member', (select to_jsonb(m) || jsonb_build_object('avatar_seed', public.avatar_seed(m))
     from public.members m where m.id=auth.uid() and club_private.student_identity() is not null),
   'emergency_contact', (select jsonb_build_object('name',c.name,'relationship',c.relationship,'phone',c.phone)
     from club_private.emergency_contacts c where c.member_id=auth.uid() and club_private.student_identity() is not null)
 );
$$;
create or replace function club_private.gallery_album_json(event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',e.id,'title',e.title,'date',e.start_date,
 'count',(select count(*) from club_private.gallery_photos p where p.event_id=e.id and p.published_at is not null and p.deleting_at is null),
 'lastSeq',coalesce((select max(publication_order) from club_private.gallery_photos p where p.event_id=e.id and p.published_at is not null and p.deleting_at is null),0),'canSetCover',club_private.is_officer(),'cover',(select club_private.gallery_photo_json(p) from club_private.gallery_photos p left join club_private.gallery_covers c on c.event_id=e.id
 where p.event_id=e.id and p.published_at is not null and p.deleting_at is null
 order by (p.id=c.photo_id) desc nulls last,coalesce(p.submitted_at,p.published_at),p.publication_order limit 1)) from public.events e where e.id=event;
$$;
-- If the author removes their post while an admin is reviewing it, retire its cases.
create function club_private.close_removed_content() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='chat_messages' then
  update club_private.moderation_cases set closed_at=now(),decision='removed',excerpt=null
   where closed_at is null and (message_id=new.id or asset_id in(select id from club_private.photo_assets where message_id=new.id));
 else
  update club_private.moderation_cases set closed_at=now(),decision='removed',excerpt=null where closed_at is null and gallery_id=new.id;
 end if;
 return new;
end;
$$;
create trigger close_removed_message after update of deleted_at on club_private.chat_messages for each row
 when(old.deleted_at is null and new.deleted_at is not null) execute function club_private.close_removed_content();
create trigger close_removed_gallery after update of deleting_at on club_private.gallery_photos for each row
 when(old.deleting_at is null and new.deleting_at is not null) execute function club_private.close_removed_content();
revoke all on function club_private.close_removed_content() from public,anon,authenticated;
commit;
