begin;
create table club_private.hike_checkouts (
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 receipt_id uuid not null unique,
 scanned_at bigint not null,
 scanner_id uuid references public.members(id) on delete set null,
 uploaded_by uuid references public.members(id) on delete set null,
 receipt jsonb not null,
 primary key(event_id,member_id)
);
alter table club_private.hike_checkouts enable row level security;
revoke all on club_private.hike_checkouts from public,anon,authenticated;
create index hike_checkouts_member on club_private.hike_checkouts(member_id);
create trigger reject_removed_checkout before insert or update on club_private.hike_checkouts
 for each row execute function club_private.reject_removed_checkin();

create function club_private.clear_removed_checkouts() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from club_private.hike_checkouts where event_id=new.event_id and member_id=new.member_id and scanned_at<=new.removed_at;
 return new;
end;
$$;
revoke all on function club_private.clear_removed_checkouts() from public,anon,authenticated;
create trigger clear_removed_checkouts after insert or update on club_private.checkin_removals
 for each row execute function club_private.clear_removed_checkouts();

create function public.record_verified_checkout(uploader_id uuid, preparation_id uuid, pass_id uuid, receipt_id uuid, scanned_at bigint, receipt_data jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare prep club_private.checkin_preparations; pass club_private.trail_passes; existing club_private.hike_checkouts;
begin
 if receipt_data->>'action' is distinct from 'check-out' then raise exception 'Expected a check-out receipt.' using errcode='22023'; end if;
 select * into prep from club_private.checkin_preparations where id=preparation_id;
 select * into pass from club_private.trail_passes where id=pass_id;
 if prep.id is null or pass.id is null or prep.permit is null or pass.barcode is null
  or receipt_data->>'permit' is distinct from prep.permit or receipt_data->>'pass' is distinct from pass.barcode
  or pass.revoked_at is not null then raise exception 'Credential unavailable.' using errcode='22023'; end if;
 if uploader_id is null or not club_private.can_check_in(prep.event_id,prep.scanner_id)
  or (uploader_id<>pass.member_id and not club_private.can_check_in(prep.event_id,uploader_id)) then raise exception 'Check-out access revoked.' using errcode='42501'; end if;
 if exists(select 1 from club_private.trail_signing_keys where id in (prep.key_id,pass.key_id) and revoked_at is not null) then raise exception 'Signing key revoked.' using errcode='42501'; end if;
 if scanned_at is null or scanned_at<prep.prepared_at-300 or scanned_at>prep.expires_at or scanned_at<pass.issued_at-300 or scanned_at>=pass.expires_at
  or scanned_at>extract(epoch from now())+300 then raise exception 'Check-out time is outside the offline window.' using errcode='22023'; end if;
 perform 1 from public.events where id=prep.event_id and published for update;
 if not found then raise exception 'Hike unavailable.' using errcode='22023'; end if;
 -- A different offline scanner may upload the check-out before the check-in.
 -- Never fabricate attendance or require upload order to imply physical order.
 -- Returning a valid member does not grant entry or attendance credit. This also
 -- covers another organiser whose offline self check-in has not uploaded yet.
 select * into existing from club_private.hike_checkouts c where c.event_id=prep.event_id and c.member_id=pass.member_id;
 if found and (existing.scanned_at>scanned_at or (existing.scanned_at=scanned_at and existing.receipt_id<=receipt_id)) then return 'duplicate'; end if;
 insert into club_private.hike_checkouts(event_id,member_id,receipt_id,scanned_at,scanner_id,uploaded_by,receipt)
 values(prep.event_id,pass.member_id,receipt_id,scanned_at,prep.scanner_id,uploader_id,receipt_data)
 on conflict(event_id,member_id) do update set receipt_id=excluded.receipt_id,scanned_at=excluded.scanned_at,scanner_id=excluded.scanner_id,uploaded_by=excluded.uploaded_by,receipt=excluded.receipt;
 return 'accepted';
end;
$$;
revoke all on function public.record_verified_checkout(uuid,uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.record_verified_checkout(uuid,uuid,uuid,uuid,bigint,jsonb) to service_role;

create function public.my_attendance_receipts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 return jsonb_build_object(
 'receipts',(select coalesce(jsonb_agg(c.receipt),'[]'::jsonb) from club_private.hike_checkins c where c.member_id=auth.uid()),
 'checkouts',(select coalesce(jsonb_agg(c.receipt),'[]'::jsonb) from club_private.hike_checkouts c where c.member_id=auth.uid()));
end;
$$;
revoke all on function public.my_attendance_receipts() from public,anon;
grant execute on function public.my_attendance_receipts() to authenticated;

create or replace function public.prepare_hike_checkin(hike_id uuid, device_public_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prep club_private.checkin_preparations; hike public.events; seconds bigint:=floor(extract(epoch from now())); signing_id text; km numeric;
begin
 if club_private.student_identity() is null or not club_private.can_check_in(hike_id) then raise exception 'Check-in access required.' using errcode='42501'; end if;
 if device_public_key is null or device_public_key !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Invalid scanner key.' using errcode='22023'; end if;
 select * into hike from public.events where id=hike_id and published;
 if not found then raise exception 'Hike unavailable.' using errcode='22023'; end if;
 select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
 if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
 if hike.distance ~ '^[0-9]+(\.[0-9]+)?\s*km$' then km:=regexp_replace(hike.distance,'\s*km$','')::numeric; end if;
 insert into club_private.checkin_preparations(event_id,scanner_id,device_key,key_id,prepared_at,expires_at,distance_km)
 values(hike_id,auth.uid(),device_public_key,signing_id,seconds,seconds+7*86400,km) returning * into prep;
 return jsonb_build_object('id',prep.id,'kid',prep.key_id,'preparedAt',seconds,'expiresAt',prep.expires_at,
  'event',jsonb_build_object('id',hike.id,'title',hike.title,'start',hike.start_date,'kind',hike.kind,'distanceKm',km),
  'permitClaims',jsonb_build_object('sub',auth.uid(),'event',hike.id,'device',device_public_key,'jti',prep.id,'iat',seconds,'exp',prep.expires_at,'title',hike.title,'start',hike.start_date,'kind',hike.kind,'distanceKm',km),
  'keys',public.trail_pass_keys(),
  'revokedPasses',(select coalesce(jsonb_agg(p.id),'[]'::jsonb) from club_private.trail_passes p join club_private.event_registrations r on r.member_id=p.member_id and r.event_id=hike.id where p.revoked_at is not null),
  'members',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'number',m.number,'avatarSeed',public.avatar_seed(m),
   'role',case when o.user_id is not null then 'admin' else coalesce(mr.role,'default') end) order by m.name,m.id),'[]'::jsonb)
   from public.members m
   left join club_private.officers o on o.user_id=m.id left join club_private.member_roles mr on mr.member_id=m.id
   where (exists(select 1 from club_private.event_registrations r where r.member_id=m.id and r.event_id=hike.id and r.status='confirmed') and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) or exists(select 1 from club_private.hike_checkins c where c.event_id=hike.id and c.member_id=m.id) or exists(select 1 from club_private.hike_checkouts c where c.event_id=hike.id and c.member_id=m.id)),
  'checkouts',(select coalesce(jsonb_agg(c.receipt),'[]'::jsonb) from club_private.hike_checkouts c where c.event_id=hike.id),
  'receipts',(select coalesce(jsonb_agg(c.receipt),'[]'::jsonb) from club_private.hike_checkins c where c.event_id=hike.id));
end;
$$;
revoke all on function public.prepare_hike_checkin(uuid,text) from public,anon;
grant execute on function public.prepare_hike_checkin(uuid,text) to authenticated;


create or replace function public.record_verified_checkin(uploader_id uuid, preparation_id uuid, pass_id uuid, receipt_id uuid, scanned_at bigint, receipt_data jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare prep club_private.checkin_preparations; pass club_private.trail_passes; existing club_private.hike_checkins;
begin
 if receipt_data ? 'action' then raise exception 'Expected a check-in receipt.' using errcode='22023'; end if;
 select * into prep from club_private.checkin_preparations where id=preparation_id;
 select * into pass from club_private.trail_passes where id=pass_id;
 if prep.id is null or pass.id is null or prep.permit is null or pass.barcode is null
  or receipt_data->>'permit' is distinct from prep.permit or receipt_data->>'pass' is distinct from pass.barcode
  or pass.revoked_at is not null then raise exception 'Credential unavailable.' using errcode='22023'; end if;
 if uploader_id is null or not club_private.can_check_in(prep.event_id,prep.scanner_id)
  or (uploader_id<>pass.member_id and not club_private.can_check_in(prep.event_id,uploader_id)) then raise exception 'Check-in access revoked.' using errcode='42501'; end if;
 if exists(select 1 from club_private.trail_signing_keys where id in (prep.key_id,pass.key_id) and revoked_at is not null) then raise exception 'Signing key revoked.' using errcode='42501'; end if;
 if scanned_at is null or scanned_at<prep.prepared_at-300 or scanned_at>prep.expires_at or scanned_at<pass.issued_at-300 or scanned_at>=pass.expires_at
  or scanned_at>extract(epoch from now())+300 then raise exception 'Check-in time is outside the offline window.' using errcode='22023'; end if;
 perform 1 from public.events where id=prep.event_id and published for update;
 if not found then raise exception 'Hike unavailable.' using errcode='22023'; end if;
 select * into existing from club_private.hike_checkins c where c.event_id=prep.event_id and c.member_id=pass.member_id;
 if found then return 'duplicate'; end if;
 -- Authorised scanners attend their own hike without needing a separate RSVP.
 -- Everyone else must still have a confirmed registration.
 if pass.member_id <> prep.scanner_id and not exists(select 1 from public.members m join club_private.event_registrations r on r.member_id=m.id and r.event_id=prep.event_id
  where m.id=pass.member_id and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date) and r.status='confirmed') then
  raise exception 'Member is no longer confirmed for this hike.' using errcode='22023'; end if;
 insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,scanner_id,uploaded_by,distance_km,receipt)
 values(prep.event_id,pass.member_id,receipt_id,scanned_at,prep.scanner_id,uploader_id,prep.distance_km,receipt_data);
 return 'accepted';
end;
$$;
revoke all on function public.record_verified_checkin(uuid,uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.record_verified_checkin(uuid,uuid,uuid,uuid,bigint,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
