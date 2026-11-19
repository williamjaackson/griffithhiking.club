begin;

create function club_private.can_manage_registrations() returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.member_role() in ('admin','manager') and exists(
  select 1 from public.members m where m.id=auth.uid() and m.status='active'
   and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date));
$$;
revoke all on function club_private.can_manage_registrations() from public,anon,authenticated;

-- A narrow roster: manager access does not expose phone or emergency contacts.
create function public.event_registration_roster(event_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare event public.events; result jsonb;
begin
 if not club_private.can_manage_registrations() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 select * into event from public.events e where e.id=event_registration_roster.event_id and e.published;
 if not found then raise exception 'Event unavailable.' using errcode='22023'; end if;
 select jsonb_build_object('eventId',event.id,'title',event.title,'mode',event.registration_mode,
  'counts',jsonb_build_object('confirmed',count(*) filter(where r.status='confirmed'),'pending',count(*) filter(where r.status='pending'),'declined',count(*) filter(where r.status='declined')),
  'members',coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'avatarSeed',public.avatar_seed(m),
   'role',case when o.user_id is not null then 'admin' else coalesce(mr.role,'default') end,
   'status',r.status,'updatedAt',r.updated_at) order by lower(m.name),m.id),'[]'::jsonb)) into result
 from club_private.event_registrations r join public.members m on m.id=r.member_id
 left join club_private.officers o on o.user_id=m.id left join club_private.member_roles mr on mr.member_id=m.id
 where r.event_id=event.id and r.status<>'cancelled';
 return result;
end;
$$;
revoke all on function public.event_registration_roster(uuid) from public,anon;
grant execute on function public.event_registration_roster(uuid) to authenticated;

create function public.manage_event_registration(event_id uuid,member_id uuid,new_status text,expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare current_registration club_private.event_registrations;
begin
 if not club_private.can_manage_registrations() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 if new_status is null or new_status not in ('confirmed','declined') then raise exception 'Choose approve or remove.' using errcode='22023'; end if;
 -- Serialise with member registration/withdrawal and event deletion.
 perform 1 from public.events e where e.id=manage_event_registration.event_id and e.published for update;
 if not found then raise exception 'Event unavailable.' using errcode='22023'; end if;
 select * into current_registration from club_private.event_registrations r
  where r.event_id=manage_event_registration.event_id and r.member_id=manage_event_registration.member_id for update;
 if not found or current_registration.status='cancelled' or expected_updated_at is null or current_registration.updated_at<>expected_updated_at then
  raise exception 'This registration changed. Refresh the list and try again.' using errcode='40001'; end if;
 if new_status='confirmed' and not exists(select 1 from public.members m where m.id=manage_event_registration.member_id and m.status='active'
  and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
  raise exception 'This member no longer has an active membership.' using errcode='22023'; end if;
 -- Removal is a reversible decision, not a member withdrawal or an attendance deletion.
 update club_private.event_registrations r set status=new_status,updated_at=clock_timestamp(),decided_by=auth.uid()
 where r.event_id=manage_event_registration.event_id and r.member_id=manage_event_registration.member_id;
end;
$$;
revoke all on function public.manage_event_registration(uuid,uuid,text,timestamptz) from public,anon;
grant execute on function public.manage_event_registration(uuid,uuid,text,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
