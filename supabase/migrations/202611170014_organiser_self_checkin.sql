begin;

create or replace function public.record_verified_checkin(uploader_id uuid, preparation_id uuid, pass_id uuid, receipt_id uuid, scanned_at bigint, receipt_data jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare prep club_private.checkin_preparations; pass club_private.trail_passes; existing club_private.hike_checkins;
begin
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
