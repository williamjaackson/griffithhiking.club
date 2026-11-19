begin;

-- All-time confirmed attendance. Equal totals share a competition rank (1,1,3).
-- Include the complete group tied at tenth, plus the caller's position separately.
create function public.hike_leaderboard() returns jsonb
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
   'leaders',coalesce((select jsonb_agg(to_jsonb(v) order by v.rank,lower(v.name),v.id) from visible v where rank<=10),'[]'::jsonb),
   'self',(select to_jsonb(v) from visible v where id=auth.uid())
 ) into result;
 return result;
end;
$$;
revoke all on function public.hike_leaderboard() from public,anon;
grant execute on function public.hike_leaderboard() to authenticated;
notify pgrst,'reload schema';
commit;
