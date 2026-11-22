begin;
-- Durable deletion cutoffs stop an old scanner upload from restoring attendance.
create table club_private.checkin_removals (
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 removed_at bigint not null check(removed_at>=0),
 operation_id uuid not null,
 removed_by uuid references public.members(id) on delete set null,
 primary key(event_id,member_id)
);
create index checkin_removals_member on club_private.checkin_removals(member_id);
alter table club_private.checkin_removals enable row level security;
revoke all on club_private.checkin_removals from public,anon,authenticated;

create function public.remove_hike_checkin(hike_id uuid,target_member uuid,removal_time bigint,operation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare removal club_private.checkin_removals;
begin
 if not club_private.can_check_in(hike_id) then raise exception 'Check-in access required.' using errcode='42501'; end if;
 if removal_time is null or removal_time<0 or removal_time>extract(epoch from now())+300 or operation_id is null then
  raise exception 'Invalid removal time.' using errcode='22023'; end if;
 perform 1 from public.events where id=hike_id and published for update;
 if not found then raise exception 'Hike unavailable.' using errcode='22023'; end if;
 if not exists(select 1 from public.members where id=target_member) then raise exception 'Member unavailable.' using errcode='22023'; end if;
 insert into club_private.checkin_removals as r(event_id,member_id,removed_at,operation_id,removed_by)
 values(hike_id,target_member,removal_time,operation_id,auth.uid())
 on conflict(event_id,member_id) do update set
  removed_at=excluded.removed_at,operation_id=excluded.operation_id,removed_by=excluded.removed_by
 where r.removed_at<excluded.removed_at;
 select * into removal from club_private.checkin_removals where event_id=hike_id and member_id=target_member;
 delete from club_private.hike_checkins where event_id=hike_id and member_id=target_member and scanned_at<=removal.removed_at;
 return jsonb_build_object('id',removal.operation_id,'eventId',hike_id,'memberId',target_member,'at',removal.removed_at);
end;
$$;
revoke all on function public.remove_hike_checkin(uuid,uuid,bigint,uuid) from public,anon;
grant execute on function public.remove_hike_checkin(uuid,uuid,bigint,uuid) to authenticated;

create function club_private.reject_removed_checkin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from club_private.checkin_removals where event_id=new.event_id and member_id=new.member_id and removed_at>=new.scanned_at) then
  raise exception 'This check-in was deleted.' using errcode='22023'; end if;
 return new;
end;
$$;
revoke all on function club_private.reject_removed_checkin() from public,anon,authenticated;
create trigger reject_removed_checkin before insert or update on club_private.hike_checkins
 for each row execute function club_private.reject_removed_checkin();

create function public.checkin_removals() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.operation_id,'eventId',r.event_id,'memberId',r.member_id,'at',r.removed_at)),'[]'::jsonb)
 from club_private.checkin_removals r
 where club_private.student_identity() is not null and (r.member_id=auth.uid() or club_private.can_check_in(r.event_id));
$$;
revoke all on function public.checkin_removals() from public,anon;
grant execute on function public.checkin_removals() to authenticated;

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
   and e.published and e.kind in ('hike','trip')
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
