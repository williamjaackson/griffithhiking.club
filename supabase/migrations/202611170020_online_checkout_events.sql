begin;
alter table public.events drop constraint events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('hike','trip','social','meeting'));

-- Only the signed-in member can request a network return for their own attendance.
create function public.prepare_my_checkout(event_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare attendance club_private.hike_checkins; signing_id text;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 select * into attendance from club_private.hike_checkins c where c.event_id=prepare_my_checkout.event_id and c.member_id=auth.uid();
 if not found then raise exception 'Your check-in has not synced yet. Show your QR code to an organiser.' using errcode='22023'; end if;
 select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
 if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
 return jsonb_build_object('checkin',attendance.receipt,'kid',signing_id);
end;
$$;
revoke all on function public.prepare_my_checkout(uuid) from public,anon;
grant execute on function public.prepare_my_checkout(uuid) to authenticated;

-- Called only by the authenticated Edge Function after it has signed the return.
-- Rechecking the original receipt prevents an old return from affecting a later visit.
create function public.record_online_checkout(member_id uuid, event_id uuid, receipt_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare attendance club_private.hike_checkins; existing club_private.hike_checkouts; returned_at bigint; return_id uuid;
begin
 if receipt_data->>'method' is distinct from 'network' or receipt_data->>'action' is distinct from 'check-out' then
  raise exception 'Expected online check-out.' using errcode='22023'; end if;
 perform 1 from public.events e where e.id=record_online_checkout.event_id and e.published for update;
 if not found then raise exception 'Event unavailable.' using errcode='22023'; end if;
 select * into attendance from club_private.hike_checkins c where c.event_id=record_online_checkout.event_id and c.member_id=record_online_checkout.member_id;
 if not found or receipt_data->>'checkInId' is distinct from attendance.receipt_id::text
  or receipt_data->>'permit' is distinct from attendance.receipt->>'permit'
  or receipt_data->>'pass' is distinct from attendance.receipt->>'pass'
  or (receipt_data->>'checkedInAt')::bigint is distinct from attendance.scanned_at then
  raise exception 'Your attendance changed. Refresh and try again.' using errcode='22023'; end if;
 if not exists(select 1 from club_private.trail_signing_keys k where k.id=receipt_data->>'kid' and k.revoked_at is null) then
  raise exception 'Signing key unavailable.' using errcode='42501'; end if;
 returned_at:=(receipt_data->>'at')::bigint; return_id:=(receipt_data->>'id')::uuid;
 if returned_at is null or return_id is null or returned_at<attendance.scanned_at or returned_at>extract(epoch from now())+300 then
  raise exception 'Invalid return time.' using errcode='22023'; end if;
 select * into existing from club_private.hike_checkouts c where c.event_id=record_online_checkout.event_id and c.member_id=record_online_checkout.member_id;
 if found and existing.scanned_at>=attendance.scanned_at then return existing.receipt; end if;
 insert into club_private.hike_checkouts(event_id,member_id,receipt_id,scanned_at,scanner_id,uploaded_by,receipt)
 values(record_online_checkout.event_id,record_online_checkout.member_id,return_id,returned_at,null,record_online_checkout.member_id,receipt_data)
 on conflict on constraint hike_checkouts_pkey do update set receipt_id=excluded.receipt_id,scanned_at=excluded.scanned_at,scanner_id=null,uploaded_by=excluded.uploaded_by,receipt=excluded.receipt;
 return receipt_data;
end;
$$;
revoke all on function public.record_online_checkout(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_online_checkout(uuid,uuid,jsonb) to service_role;

-- Keep the existing RPC names compatible with installed clients. Counts now include
-- all club events; only recorded walking distances contribute kilometres.
create or replace function public.my_hike_history() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('event',to_jsonb(e),'distanceKm',c.distance_km,'checkedInAt',c.scanned_at) order by e.start_date desc,e.id),'[]'::jsonb)
 from club_private.hike_checkins c join public.app_events() e on e.id=c.event_id
 where c.member_id=auth.uid() and club_private.student_identity() is not null;
$$;

create or replace function public.hike_leaderboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if club_private.student_identity() is null or not exists(
   select 1 from public.members where id=auth.uid() and status='active'
   and (valid_until is null or valid_until >= (now() at time zone 'Australia/Brisbane')::date)
 ) then raise exception 'An active membership is required.' using errcode='42501'; end if;
 with totals as (
   select m.id,m.name,count(*)::integer as hikes
   from public.members m join club_private.hike_checkins c on c.member_id=m.id
   join public.events e on e.id=c.event_id
   where m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)
   and e.published
   group by m.id,m.name
 ), ranked as materialized (
   select t.*,rank() over(order by hikes desc)::integer as rank,
     count(*) over(partition by hikes)>1 as tied
   from totals t
 ), visible as (
   select r.*,a.seed as avatar_seed,
     case when o.user_id is not null then 'admin' else coalesce(mr.role,'default') end as role
   from ranked r
   left join club_private.member_avatar_seeds a on a.member_id=r.id
   left join club_private.officers o on o.user_id=r.id
   left join club_private.member_roles mr on mr.member_id=r.id
   where r.rank<=10 or r.id=auth.uid()
 )
 select jsonb_build_object(
   'leaders',coalesce((select jsonb_agg(to_jsonb(v) order by v.rank,lower(v.name),v.id) from (select * from visible where rank<=10 order by rank,lower(name),id limit 10) v),'[]'::jsonb),
   'self',(select to_jsonb(v) from visible v where id=auth.uid())
 ) into result;
 return result;
end;
$$;
revoke all on function public.hike_leaderboard() from public,anon;
grant execute on function public.hike_leaderboard() to authenticated;

notify pgrst,'reload schema';
commit;
