begin;

create table club_private.trail_signing_keys (
 id text primary key check(id ~ '^[A-Za-z0-9_-]{1,32}$'),
 public_key text not null,
 issuing boolean not null default false,
 revoked_at timestamptz
);
create unique index one_trail_issuer on club_private.trail_signing_keys(issuing) where issuing;
create table club_private.trail_passes (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references public.members(id) on delete cascade,
 key_id text not null references club_private.trail_signing_keys(id),
 issued_at bigint not null,
 expires_at bigint not null,
 barcode text unique,
 revoked_at timestamptz,
 check(expires_at>issued_at)
);
create index trail_pass_member on club_private.trail_passes(member_id);
create table club_private.checkin_preparations (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id) on delete cascade,
 scanner_id uuid not null references public.members(id) on delete cascade,
 device_key text not null check(length(device_key)=43),
 key_id text not null references club_private.trail_signing_keys(id),
 prepared_at bigint not null,
 expires_at bigint not null,
 distance_km numeric check(distance_km >= 0 and distance_km <= 10000),
 permit text unique
);
create table club_private.hike_checkins (
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 receipt_id uuid not null unique,
 scanned_at bigint not null,
 scanner_id uuid references public.members(id) on delete set null,
 uploaded_by uuid references public.members(id) on delete set null,
 distance_km numeric,
 receipt jsonb not null,
 synced_at timestamptz not null default now(),
 primary key(event_id,member_id)
);
alter table club_private.trail_signing_keys enable row level security;
alter table club_private.trail_passes enable row level security;
alter table club_private.checkin_preparations enable row level security;
alter table club_private.hike_checkins enable row level security;
revoke all on club_private.trail_signing_keys,club_private.trail_passes,club_private.checkin_preparations,club_private.hike_checkins from public,anon,authenticated;

create function club_private.can_check_in(hike_id uuid, actor uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
 select actor is not null and exists(select 1 from public.members m where m.id=actor and m.status='active'
  and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date))
 and exists(select 1 from auth.identities i where i.user_id=actor and i.provider='azure'
  and i.identity_data->>'iss'='https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
  and i.identity_data->'custom_claims'->>'tid'='5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
  and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$')
 and (exists(select 1 from club_private.officers where user_id=actor)
  or exists(select 1 from club_private.member_roles where member_id=actor and role='manager')
  or exists(select 1 from club_private.event_organisers where event_id=hike_id and member_id=actor));
$$;
revoke all on function club_private.can_check_in(uuid,uuid) from public,anon,authenticated;

create function public.trail_pass_keys() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'key',public_key) order by id),'[]'::jsonb)
 from club_private.trail_signing_keys where revoked_at is null;
$$;
revoke all on function public.trail_pass_keys() from public;
grant execute on function public.trail_pass_keys() to anon,authenticated,service_role;

create function public.prepare_my_trail_pass() returns jsonb
language plpgsql security definer set search_path='' as $$
declare pass club_private.trail_passes; signing_id text; seconds bigint:=floor(extract(epoch from now())); expiry bigint; member public.members;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 select * into member from public.members m where m.id=auth.uid() for update;
 if not found or member.status<>'active' or member.valid_until<(now() at time zone 'Australia/Brisbane')::date then
  raise exception 'An active membership is required.' using errcode='42501'; end if;
 expiry:=seconds+90*86400;
 if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
 select p.* into pass from club_private.trail_passes p join club_private.trail_signing_keys k on k.id=p.key_id
 where p.member_id=auth.uid() and p.revoked_at is null and k.revoked_at is null
 and p.expires_at>seconds and (p.expires_at>seconds+7*86400 or p.expires_at>=expiry-60) order by p.issued_at desc limit 1;
 if not found then
  select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
  if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
  expiry:=seconds+90*86400;
  if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
  insert into club_private.trail_passes(member_id,key_id,issued_at,expires_at)
  values(auth.uid(),signing_id,seconds,expiry) returning * into pass;
 end if;
 return jsonb_build_object('kid',pass.key_id,'barcode',pass.barcode,'claims',jsonb_build_object('sub',pass.member_id,'jti',pass.id,'iat',pass.issued_at,'exp',pass.expires_at));
end;
$$;
revoke all on function public.prepare_my_trail_pass() from public,anon;
grant execute on function public.prepare_my_trail_pass() to authenticated;

-- Only the signing service can publish a credential. Clients cannot mint passes.
create function public.publish_trail_pass(pass_id uuid, barcode_value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if barcode_value is null or length(barcode_value)>1024 or barcode_value !~ '^GHC1\.' then raise exception 'Invalid pass.'; end if;
 update club_private.trail_passes set barcode=barcode_value where id=pass_id and revoked_at is null and (barcode is null or barcode=barcode_value);
 if not found then raise exception 'Pass unavailable.'; end if;
end;
$$;
revoke all on function public.publish_trail_pass(uuid,text) from public,anon,authenticated;
grant execute on function public.publish_trail_pass(uuid,text) to service_role;

create function public.prepare_hike_checkin(hike_id uuid, device_public_key text) returns jsonb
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
   from club_private.event_registrations r join public.members m on m.id=r.member_id
   left join club_private.officers o on o.user_id=m.id left join club_private.member_roles mr on mr.member_id=m.id
   where r.event_id=hike.id and r.status='confirmed' and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)),
  'receipts',(select coalesce(jsonb_agg(c.receipt),'[]'::jsonb) from club_private.hike_checkins c where c.event_id=hike.id));
end;
$$;
revoke all on function public.prepare_hike_checkin(uuid,text) from public,anon;
grant execute on function public.prepare_hike_checkin(uuid,text) to authenticated;

create function public.publish_checkin_permit(preparation_id uuid, permit_value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if permit_value is null or length(permit_value)>2048 or permit_value !~ '^GHC-HOST1\.' then raise exception 'Invalid permit.'; end if;
 update club_private.checkin_preparations set permit=permit_value where id=preparation_id and (permit is null or permit=permit_value);
 if not found then raise exception 'Preparation unavailable.'; end if;
end;
$$;
revoke all on function public.publish_checkin_permit(uuid,text) from public,anon,authenticated;
grant execute on function public.publish_checkin_permit(uuid,text) to service_role;

-- The edge service verifies both club signatures and the device receipt signature.
-- SQL independently checks saved credentials, uploader/scanner authority and registration.
create function public.record_verified_checkin(uploader_id uuid, preparation_id uuid, pass_id uuid, receipt_id uuid, scanned_at bigint, receipt_data jsonb)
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
 if not exists(select 1 from public.members m join club_private.event_registrations r on r.member_id=m.id and r.event_id=prep.event_id
  where m.id=pass.member_id and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date) and r.status='confirmed') then
  raise exception 'Member is no longer confirmed for this hike.' using errcode='22023'; end if;
 insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,scanner_id,uploaded_by,distance_km,receipt)
 values(prep.event_id,pass.member_id,receipt_id,scanned_at,prep.scanner_id,uploader_id,prep.distance_km,receipt_data);
 return 'accepted';
end;
$$;
revoke all on function public.record_verified_checkin(uuid,uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.record_verified_checkin(uuid,uuid,uuid,uuid,bigint,jsonb) to service_role;

create function public.my_hike_history() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('event',to_jsonb(e),'distanceKm',c.distance_km,'checkedInAt',c.scanned_at) order by e.start_date desc,e.id),'[]'::jsonb)
 from club_private.hike_checkins c join public.app_events() e on e.id=c.event_id
 where c.member_id=auth.uid() and e.kind in ('hike','trip') and club_private.student_identity() is not null;
$$;
revoke all on function public.my_hike_history() from public,anon;
grant execute on function public.my_hike_history() to authenticated;
notify pgrst,'reload schema';
commit;
