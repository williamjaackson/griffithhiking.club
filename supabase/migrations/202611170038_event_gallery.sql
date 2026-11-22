begin;
create sequence club_private.gallery_publication_seq;
create table club_private.gallery_photos (
 id uuid primary key,
 event_id uuid references public.events(id) on delete set null,
 owner_id uuid references public.members(id) on delete set null,
 original_path text not null unique, preview_path text not null unique,
 filename text not null, mime_type text not null,
 bytes bigint not null check(bytes between 1 and 52428800),
 preview_bytes integer not null check(preview_bytes between 1 and 2097152),
 width integer not null check(width between 1 and 65535), height integer not null check(height between 1 and 65535),
 created_at timestamptz not null default now(),
 published_at timestamptz, publication_order bigint unique,
 deleting_at timestamptz
);
create index gallery_photos_event on club_private.gallery_photos(event_id,publication_order) where published_at is not null and deleting_at is null;
create table club_private.gallery_covers (
 event_id uuid primary key references public.events(id) on delete cascade,
 photo_id uuid references club_private.gallery_photos(id) on delete set null
);
alter table club_private.gallery_photos enable row level security;
alter table club_private.gallery_covers enable row level security;
revoke all on club_private.gallery_photos,club_private.gallery_covers,club_private.gallery_publication_seq from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('event-gallery','event-gallery',false,52428800,array['image/jpeg','image/png','image/heic','image/heif','image/webp','image/gif','image/avif']);
create function club_private.gallery_access(event uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.student_identity() is not null and club_private.chat_active(auth.uid()) and exists(
 select 1 from public.events e where e.id=event and e.published and
 (club_private.is_officer() or exists(select 1 from club_private.hike_checkins c where c.event_id=e.id and c.member_id=auth.uid())));
$$;
create function club_private.gallery_photo_json(p club_private.gallery_photos) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p.id,'eventId',p.event_id,'owner',club_private.chat_person(p.owner_id),'path',p.original_path,'previewPath',p.preview_path,'filename',p.filename,'mimeType',p.mime_type,'bytes',p.bytes,'width',p.width,'height',p.height,'createdAt',p.published_at,'seq',p.publication_order,'canDelete',p.owner_id=auth.uid() or club_private.is_officer());
$$;
create function club_private.gallery_album_json(event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',e.id,'title',e.title,'date',e.start_date,
 'count',(select count(*) from club_private.gallery_photos p where p.event_id=e.id and p.published_at is not null and p.deleting_at is null),
 'lastSeq',coalesce((select max(publication_order) from club_private.gallery_photos p where p.event_id=e.id and p.published_at is not null and p.deleting_at is null),0),'canSetCover',club_private.is_officer(),'cover',(select club_private.gallery_photo_json(p) from club_private.gallery_photos p left join club_private.gallery_covers c on c.event_id=e.id
 where p.event_id=e.id and p.published_at is not null and p.deleting_at is null
 order by (p.id=c.photo_id) desc nulls last,p.publication_order limit 1)) from public.events e where e.id=event;
$$;
create function public.gallery_albums(search_query text default '',before_date date default null,before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 return coalesce((select jsonb_agg(club_private.gallery_album_json(e.id) order by e.start_date desc,e.id desc) from (
 select e.* from public.events e where club_private.gallery_access(e.id)
 and position(lower(btrim(coalesce(search_query,''))) in lower(e.title))>0
 and (before_date is null or (e.start_date,e.id)<(before_date,before_id)) order by e.start_date desc,e.id desc limit 24) e),'[]'::jsonb);
end;
$$;
create function public.gallery_album(event uuid,after_seq bigint default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.gallery_access(event) then raise exception 'Album unavailable.' using errcode='42501'; end if;
 return jsonb_build_object('album',club_private.gallery_album_json(event),'photos',coalesce((select jsonb_agg(club_private.gallery_photo_json(p) order by p.publication_order) from (
 select * from club_private.gallery_photos p where p.event_id=event and p.published_at is not null and p.deleting_at is null and p.publication_order>coalesce(after_seq,0) order by p.publication_order limit 100) p),'[]'::jsonb));
end;
$$;
create function club_private.gallery_can_upload(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.gallery_photos p where object_name in(p.original_path,p.preview_path) and p.owner_id=auth.uid() and p.published_at is null and p.deleting_at is null and p.created_at>now()-interval '24 hours' and club_private.gallery_access(p.event_id));
$$;
create function club_private.gallery_can_read(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.gallery_photos p where object_name in(p.original_path,p.preview_path) and p.deleting_at is null and club_private.gallery_access(p.event_id) and (p.published_at is not null or (p.owner_id=auth.uid() and p.created_at>now()-interval '24 hours')));
$$;
create policy gallery_upload on storage.objects for insert to authenticated with check(bucket_id='event-gallery' and club_private.gallery_can_upload(name));
create policy gallery_read on storage.objects for select to authenticated using(bucket_id='event-gallery' and club_private.gallery_can_read(name));
-- No update/delete policies: originals are immutable. Cleanup uses the Storage API.
create function public.gallery_prepare(photo uuid,event uuid,file_name text,mime text,file_bytes bigint,thumbnail_bytes integer,pixel_width integer,pixel_height integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos; extension text; safe_name text;
begin
 if not club_private.gallery_access(event) then raise exception 'Album unavailable.' using errcode='42501'; end if;
 extension:=case mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/heic' then 'heic' when 'image/heif' then 'heif' when 'image/webp' then 'webp' when 'image/gif' then 'gif' when 'image/avif' then 'avif' end;
 if photo is null or extension is null or file_bytes is null or file_bytes not between 1 and 52428800 or thumbnail_bytes is null or thumbnail_bytes not between 1 and 2097152 or pixel_width is null or pixel_height is null or pixel_width not between 1 and 65535 or pixel_height not between 1 and 65535 then raise exception 'Choose a supported photo under 50 MB.' using errcode='22023'; end if;
 safe_name:=left(regexp_replace(coalesce(nullif(btrim(file_name),''),'photo.'||extension),'[[:cntrl:]/\\]','_','g'),180);
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,38));
 if (select count(*) from club_private.gallery_photos where owner_id=auth.uid() and published_at is null and deleting_at is null)>100 then raise exception 'Finish your pending uploads first.' using errcode='22023'; end if;
 insert into club_private.gallery_photos(id,event_id,owner_id,original_path,preview_path,filename,mime_type,bytes,preview_bytes,width,height)
 values(photo,event,auth.uid(),auth.uid()||'/'||photo||'/original.'||extension,auth.uid()||'/'||photo||'/preview.jpg',safe_name,mime,file_bytes,thumbnail_bytes,pixel_width,pixel_height) on conflict(id) do nothing;
 select * into p from club_private.gallery_photos where id=photo for update;
 if p.owner_id is distinct from auth.uid() or p.event_id is distinct from event or p.deleting_at is not null or p.bytes<>file_bytes or p.preview_bytes<>thumbnail_bytes or p.mime_type<>mime or p.width<>pixel_width or p.height<>pixel_height or (p.published_at is null and p.created_at<=now()-interval '24 hours') then raise exception 'Photo upload unavailable. Choose the photo again.' using errcode='22023'; end if;
 return club_private.gallery_photo_json(p)||jsonb_build_object('published',p.published_at is not null);
end;
$$;
create function public.gallery_publish(photo uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos;
begin
 select * into p from club_private.gallery_photos where id=photo for update;
 if not found or p.owner_id is distinct from auth.uid() or not club_private.gallery_access(p.event_id) or p.deleting_at is not null then raise exception 'Photo upload unavailable.' using errcode='42501'; end if;
 if p.published_at is not null then return; end if;
 if p.created_at<=now()-interval '24 hours' then raise exception 'Choose the photo again.' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects where bucket_id='event-gallery' and name=p.original_path and (metadata->>'size')::bigint=p.bytes and metadata->>'mimetype'=p.mime_type)
 or not exists(select 1 from storage.objects where bucket_id='event-gallery' and name=p.preview_path and (metadata->>'size')::bigint=p.preview_bytes and metadata->>'mimetype'='image/jpeg') then raise exception 'Photo upload is incomplete. Try again.' using errcode='40001'; end if;
 -- Serialise first publication within an album, so completion order is stable.
 perform 1 from public.events where id=p.event_id for update;
 update club_private.gallery_photos set published_at=clock_timestamp(),publication_order=nextval('club_private.gallery_publication_seq') where id=photo;
end;
$$;
create function public.gallery_set_cover(event uuid,photo uuid default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not club_private.is_officer() or not club_private.gallery_access(event) then raise exception 'Only admins can change album covers.' using errcode='42501'; end if;
 if photo is not null and not exists(select 1 from club_private.gallery_photos p where p.id=photo and p.event_id=event and p.published_at is not null and p.deleting_at is null) then raise exception 'Photo unavailable.' using errcode='22023'; end if;
 insert into club_private.gallery_covers(event_id,photo_id) values(event,photo) on conflict(event_id) do update set photo_id=excluded.photo_id;
end;
$$;
create function public.gallery_delete(photo uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos;
begin
 select * into p from club_private.gallery_photos where id=photo for update;
 if not found or not club_private.gallery_access(p.event_id) or (p.owner_id is distinct from auth.uid() and not club_private.is_officer()) then raise exception 'Photo unavailable.' using errcode='42501'; end if;
 update club_private.gallery_photos set deleting_at=coalesce(deleting_at,now()) where id=photo;
end;
$$;
create function public.claim_unused_gallery_photos() returns jsonb
language sql security definer set search_path='' as $$
 with due as(select id from club_private.gallery_photos where deleting_at is not null or owner_id is null or event_id is null or (published_at is null and created_at<now()-interval '24 hours') order by created_at limit 30 for update skip locked),
 claimed as(update club_private.gallery_photos p set deleting_at=coalesce(p.deleting_at,now()) from due where p.id=due.id returning p.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'paths',jsonb_build_array(original_path,preview_path))),'[]'::jsonb) from claimed;
$$;
create function public.finish_gallery_cleanup(photo_ids uuid[]) returns void
language sql security definer set search_path='' as $$ delete from club_private.gallery_photos where id=any(photo_ids) and deleting_at is not null; $$;
revoke all on function club_private.gallery_access(uuid),club_private.gallery_photo_json(club_private.gallery_photos),club_private.gallery_album_json(uuid),club_private.gallery_can_upload(text),club_private.gallery_can_read(text) from public,anon,authenticated;
grant execute on function club_private.gallery_can_upload(text),club_private.gallery_can_read(text) to authenticated;
revoke all on function public.gallery_albums(text,date,uuid),public.gallery_album(uuid,bigint),public.gallery_prepare(uuid,uuid,text,text,bigint,integer,integer,integer),public.gallery_publish(uuid),public.gallery_set_cover(uuid,uuid),public.gallery_delete(uuid),public.claim_unused_gallery_photos(),public.finish_gallery_cleanup(uuid[]) from public,anon,authenticated;
grant execute on function public.gallery_albums(text,date,uuid),public.gallery_album(uuid,bigint),public.gallery_prepare(uuid,uuid,text,text,bigint,integer,integer,integer),public.gallery_publish(uuid),public.gallery_set_cover(uuid,uuid),public.gallery_delete(uuid) to authenticated;
grant execute on function public.claim_unused_gallery_photos(),public.finish_gallery_cleanup(uuid[]) to service_role;
commit;
