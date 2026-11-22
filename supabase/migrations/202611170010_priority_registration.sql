begin;

-- Existing officers remain the sole admin authority. These lower roles confer
-- priority registration only; manager publishing/review is a separate checkpoint.
create table club_private.member_roles (
 member_id uuid primary key references public.members(id) on delete cascade,
 role text not null check (role in ('manager','priority')),
 assigned_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now()
);
alter table club_private.member_roles enable row level security;
revoke all on club_private.member_roles from public,anon,authenticated;

create function club_private.member_role() returns text
language sql stable security definer set search_path = '' as $$
 select case
   when club_private.student_identity() is null then 'default'
   when club_private.is_officer() then 'admin'
   else coalesce((select r.role from club_private.member_roles r where r.member_id=auth.uid()),'default')
 end;
$$;
revoke all on function club_private.member_role() from public,anon,authenticated;

-- Only an existing admin may assign or remove manager / priority status.
-- This endpoint cannot create admins or downgrade existing admins.
create function public.set_member_role(member_id uuid,new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 if new_role is null or new_role not in ('default','manager','priority') then
   raise exception 'Choose member, manager or priority.' using errcode='22023'; end if;
 perform 1 from public.members m where m.id=set_member_role.member_id for update;
 if not found then raise exception 'Member unavailable.' using errcode='22023'; end if;
 if exists(select 1 from club_private.officers o where o.user_id=set_member_role.member_id) then
   raise exception 'Admin roles cannot be changed here.' using errcode='22023'; end if;
 if new_role='default' then
   delete from club_private.member_roles r where r.member_id=set_member_role.member_id;
 else
   insert into club_private.member_roles(member_id,role,assigned_by)
   values(set_member_role.member_id,new_role,auth.uid())
   on conflict on constraint member_roles_pkey do update
   set role=excluded.role,assigned_by=excluded.assigned_by,updated_at=now();
 end if;
end;
$$;
revoke all on function public.set_member_role(uuid,text) from public,anon;
grant execute on function public.set_member_role(uuid,text) to authenticated;

create or replace function public.app_account() returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object(
   'eligible', club_private.student_identity() is not null,
   'suggested_name', nullif(btrim(club_private.student_identity()->>'full_name'), ''),
   'is_officer', club_private.is_officer(),
   'role', club_private.member_role(),
   'member', (select to_jsonb(m) || jsonb_build_object('avatar_seed', public.avatar_seed(m))
     from public.members m where m.id=auth.uid() and club_private.student_identity() is not null),
   'emergency_contact', (select jsonb_build_object('name',c.name,'relationship',c.relationship,'phone',c.phone)
     from club_private.emergency_contacts c where c.member_id=auth.uid() and club_private.student_identity() is not null)
 );
$$;
create or replace function public.register_for_event(event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare hike public.events; existing_status text; next_status text; priority_access boolean;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith student account.' using errcode='42501'; end if;
 if not exists (select 1 from public.members m where m.id=auth.uid() and m.status='active'
   and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
   raise exception 'An active membership is required to register.' using errcode='42501'; end if;
 select * into hike from public.events e where e.id=register_for_event.event_id for update;
 if not found or not hike.published then raise exception 'This event is unavailable.' using errcode='22023'; end if;
 if coalesce(hike.end_date,hike.start_date) < (now() at time zone 'Australia/Brisbane')::date then
   raise exception 'Registration has closed.' using errcode='22023'; end if;
 select r.status into existing_status from club_private.event_registrations r
   where r.event_id=hike.id and r.member_id=auth.uid();
 priority_access := club_private.member_role() in ('admin','manager','priority');
 -- A previous decline remains an explicit admin decision, even for priority members.
 if existing_status in ('confirmed','declined') or (existing_status='pending' and not priority_access) then return; end if;
 next_status := case when hike.registration_mode='approval' and not priority_access then 'pending' else 'confirmed' end;
 insert into club_private.event_registrations(event_id,member_id,status)
 values(hike.id,auth.uid(),next_status)
 on conflict on constraint event_registrations_pkey do update
 set status=excluded.status,requested_at=now(),updated_at=now(),decided_by=null;
end;
$$;

notify pgrst,'reload schema';
commit;
