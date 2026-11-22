begin;
-- Undoing a return preserves check-in and prevents late uploads from restoring it.
create table club_private.checkout_removals (
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 removed_at bigint not null check(removed_at>=0),
 operation_id uuid not null,
 removed_by uuid references public.members(id) on delete set null,
 primary key(event_id,member_id)
);
create index checkout_removals_member on club_private.checkout_removals(member_id);
alter table club_private.checkout_removals enable row level security;
revoke all on club_private.checkout_removals from public,anon,authenticated;

create function public.remove_event_checkout(hike_id uuid,target_member uuid,removal_time bigint,operation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare removal club_private.checkout_removals;
begin
 if not club_private.can_check_in(hike_id) then raise exception 'Check-in access required.' using errcode='42501'; end if;
 if removal_time is null or removal_time<0 or removal_time>extract(epoch from now())+300 or operation_id is null then
  raise exception 'Invalid removal time.' using errcode='22023'; end if;
 perform 1 from public.events where id=hike_id and published for update;
 if not found then raise exception 'Event unavailable.' using errcode='22023'; end if;
 if not exists(select 1 from public.members where id=target_member) then raise exception 'Member unavailable.' using errcode='22023'; end if;
 insert into club_private.checkout_removals as r(event_id,member_id,removed_at,operation_id,removed_by)
 values(hike_id,target_member,removal_time,operation_id,auth.uid())
 on conflict(event_id,member_id) do update set
  removed_at=excluded.removed_at,operation_id=excluded.operation_id,removed_by=excluded.removed_by
 where r.removed_at<excluded.removed_at;
 select * into removal from club_private.checkout_removals where event_id=hike_id and member_id=target_member;
 delete from club_private.hike_checkouts where event_id=hike_id and member_id=target_member and scanned_at<=removal.removed_at;
 return jsonb_build_object('id',removal.operation_id,'eventId',hike_id,'memberId',target_member,'at',removal.removed_at);
end;
$$;
revoke all on function public.remove_event_checkout(uuid,uuid,bigint,uuid) from public,anon;
grant execute on function public.remove_event_checkout(uuid,uuid,bigint,uuid) to authenticated;

create function club_private.reject_undone_checkout() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from club_private.checkout_removals where event_id=new.event_id and member_id=new.member_id and removed_at>=new.scanned_at) then
  raise exception 'This check-out was undone.' using errcode='22023'; end if;
 return new;
end;
$$;
revoke all on function club_private.reject_undone_checkout() from public,anon,authenticated;
create trigger reject_undone_checkout before insert or update on club_private.hike_checkouts
 for each row execute function club_private.reject_undone_checkout();

create function public.checkout_removals() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.operation_id,'eventId',r.event_id,'memberId',r.member_id,'at',r.removed_at)),'[]'::jsonb)
 from club_private.checkout_removals r
 where club_private.student_identity() is not null and (r.member_id=auth.uid() or club_private.can_check_in(r.event_id));
$$;
revoke all on function public.checkout_removals() from public,anon;
grant execute on function public.checkout_removals() to authenticated;

create or replace function public.prepare_my_checkout(event_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare attendance club_private.hike_checkins; signing_id text;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 select * into attendance from club_private.hike_checkins c where c.event_id=prepare_my_checkout.event_id and c.member_id=auth.uid();
 if not found then raise exception 'Your check-in has not synced yet. Show your QR code to an organiser.' using errcode='22023'; end if;
 select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
 if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
 return jsonb_build_object('checkin',attendance.receipt,'kid',signing_id,'notBefore',coalesce((select r.removed_at+1 from club_private.checkout_removals r where r.event_id=prepare_my_checkout.event_id and r.member_id=auth.uid()),0));
end;
$$;
revoke all on function public.prepare_my_checkout(uuid) from public,anon;
grant execute on function public.prepare_my_checkout(uuid) to authenticated;


-- Read-only member drawer. Contact data is included only for a current admin.
create function public.member_profile(target_member uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare target public.members; result jsonb; position jsonb; stats jsonb;
begin
 if club_private.student_identity() is null or not exists(select 1 from public.members m where m.id=auth.uid() and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
  raise exception 'An active membership is required.' using errcode='42501'; end if;
 select * into target from public.members where id=target_member;
 if not found then raise exception 'Member unavailable.' using errcode='22023'; end if;
 select jsonb_build_object('hikes',count(*),'distanceKm',coalesce(sum(c.distance_km),0),'longestHikeKm',coalesce(max(c.distance_km),0)) into stats
 from club_private.hike_checkins c join public.events e on e.id=c.event_id where c.member_id=target_member and e.published;
 with totals as (
  select m.id,count(*)::integer as events from public.members m join club_private.hike_checkins c on c.member_id=m.id join public.events e on e.id=c.event_id
  where m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date) and e.published group by m.id
 ), ranked as (select id,rank() over(order by events desc)::integer as rank,count(*) over(partition by events)>1 as tied from totals)
 select jsonb_build_object('rank',rank,'tied',tied) into position from ranked where id=target_member;
 result:=jsonb_build_object('id',target.id,'name',target.name,'avatarSeed',public.avatar_seed(target),
 'role',case when exists(select 1 from club_private.officers where user_id=target.id) then 'admin' else coalesce((select role from club_private.member_roles where member_id=target.id),'default') end,
 'email',(select lower(i.identity_data->>'preferred_username') from auth.identities i where i.user_id=target.id and i.provider='azure'
  and i.identity_data->>'iss'='https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
  and i.identity_data->'custom_claims'->>'tid'='5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
  and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$' limit 1),
 'stats',stats,'position',position);
 if club_private.is_officer() then
  result:=result||jsonb_build_object('phone',target.phone,'emergencyContact',(select jsonb_build_object('name',c.name,'relationship',c.relationship,'phone',c.phone) from club_private.emergency_contacts c where c.member_id=target.id));
 end if;
 return result;
end;
$$;
revoke all on function public.member_profile(uuid) from public,anon;
grant execute on function public.member_profile(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
