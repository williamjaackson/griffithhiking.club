begin;
alter table club_private.gallery_photos add column taken_at timestamptz;
create or replace function club_private.gallery_photo_json(p club_private.gallery_photos) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p.id,'eventId',p.event_id,'owner',club_private.chat_person(p.owner_id),'path',p.original_path,'previewPath',p.preview_path,'filename',p.filename,'mimeType',p.mime_type,'bytes',p.bytes,'width',p.width,'height',p.height,'createdAt',p.published_at,'takenAt',p.taken_at,'seq',p.publication_order,'canDelete',p.owner_id=auth.uid() or club_private.is_officer());
$$;
drop function public.gallery_prepare(uuid,uuid,text,text,bigint,integer,integer,integer);
create function public.gallery_prepare(photo uuid,event uuid,file_name text,mime text,file_bytes bigint,thumbnail_bytes integer,pixel_width integer,pixel_height integer,captured_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p club_private.gallery_photos; extension text; safe_name text;
begin
 if not club_private.gallery_access(event) then raise exception 'Album unavailable.' using errcode='42501'; end if;
 extension:=case mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/heic' then 'heic' when 'image/heif' then 'heif' when 'image/webp' then 'webp' when 'image/gif' then 'gif' when 'image/avif' then 'avif' end;
 if captured_at is not null and (not isfinite(captured_at) or captured_at<'1900-01-01'::timestamptz or captured_at>='3000-01-01'::timestamptz) then raise exception 'Invalid photo capture date.' using errcode='22023'; end if;
 if photo is null or extension is null or file_bytes is null or file_bytes not between 1 and 52428800 or thumbnail_bytes is null or thumbnail_bytes not between 1 and 2097152 or pixel_width is null or pixel_height is null or pixel_width not between 1 and 65535 or pixel_height not between 1 and 65535 then raise exception 'Choose a supported photo under 50 MB.' using errcode='22023'; end if;
 safe_name:=left(regexp_replace(coalesce(nullif(btrim(file_name),''),'photo.'||extension),'[[:cntrl:]/\\]','_','g'),180);
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,38));
 if (select count(*) from club_private.gallery_photos where owner_id=auth.uid() and published_at is null and deleting_at is null)>100 then raise exception 'Finish your pending uploads first.' using errcode='22023'; end if;
 insert into club_private.gallery_photos(id,event_id,owner_id,original_path,preview_path,filename,mime_type,bytes,preview_bytes,width,height,taken_at)
 values(photo,event,auth.uid(),auth.uid()||'/'||photo||'/original.'||extension,auth.uid()||'/'||photo||'/preview.jpg',safe_name,mime,file_bytes,thumbnail_bytes,pixel_width,pixel_height,captured_at) on conflict(id) do nothing;
 select * into p from club_private.gallery_photos where id=photo for update;
 if p.owner_id is distinct from auth.uid() or p.event_id is distinct from event or p.deleting_at is not null or p.bytes<>file_bytes or p.preview_bytes<>thumbnail_bytes or p.mime_type<>mime or p.width<>pixel_width or p.height<>pixel_height or p.taken_at is distinct from captured_at or (p.published_at is null and p.created_at<=now()-interval '24 hours') then raise exception 'Photo upload unavailable. Choose the photo again.' using errcode='22023'; end if;
 return club_private.gallery_photo_json(p)||jsonb_build_object('published',p.published_at is not null);
end;
$$;
revoke all on function public.gallery_prepare(uuid,uuid,text,text,bigint,integer,integer,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.gallery_prepare(uuid,uuid,text,text,bigint,integer,integer,integer,timestamptz) to authenticated;
commit;
