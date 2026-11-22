begin;

-- Include role changes in the existing optimistic profile version.
create or replace function club_private.member_profile_version(target_member uuid) returns text
language sql stable security definer set search_path='' as $$
 select md5(jsonb_build_array(m.name,m.phone,m.phone_verified_at,
  (select to_jsonb(c) from club_private.emergency_contacts c where c.member_id=m.id),
  (select b.bio from club_private.member_bios b where b.member_id=m.id),
  club_private.member_microsoft_name(m.id),
  exists(select 1 from club_private.officers o where o.user_id=m.id),
  (select to_jsonb(r) from club_private.member_roles r where r.member_id=m.id))::text)
 from public.members m where m.id=target_member;
$$;

-- Serialize role mutations, then recheck authority, including calls from old clients.
alter function public.set_member_role(uuid,text) rename to set_member_role_legacy;
alter function public.set_member_role_legacy(uuid,text) set schema club_private;
create or replace function club_private.set_member_role_legacy(member_id uuid,new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
 if new_role is null or new_role not in ('default','manager','priority') then
   raise exception 'Choose member, manager or priority.' using errcode='22023'; end if;
 perform 1 from public.members m where m.id=set_member_role_legacy.member_id for update;
 if not found then raise exception 'Member unavailable.' using errcode='22023'; end if;
 if exists(select 1 from club_private.officers o where o.user_id=set_member_role_legacy.member_id) then
   raise exception 'Admin roles cannot be changed here.' using errcode='22023'; end if;
 if new_role='default' then
   delete from club_private.member_roles r where r.member_id=set_member_role_legacy.member_id;
 else
   insert into club_private.member_roles(member_id,role,assigned_by)
   values(set_member_role_legacy.member_id,new_role,auth.uid())
   on conflict on constraint member_roles_pkey do update
   set role=excluded.role,assigned_by=excluded.assigned_by,updated_at=now();
 end if;
end;
$$;
revoke all on function club_private.set_member_role_legacy(uuid,text) from public,anon,authenticated;
create function club_private.lock_role_edit() returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(20261117,24);
 if not club_private.is_officer() or not exists(select 1 from public.members m where m.id=auth.uid() and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
  raise exception 'Admin access required.' using errcode='42501'; end if;
end;
$$;
revoke all on function club_private.lock_role_edit() from public,anon,authenticated;
create function public.set_member_role(member_id uuid,new_role text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform club_private.lock_role_edit();
 perform club_private.set_member_role_legacy(member_id,new_role);
end;
$$;
revoke all on function public.set_member_role(uuid,text) from public,anon;
grant execute on function public.set_member_role(uuid,text) to authenticated;

-- One transaction saves both the profile and role. Omitted roles preserve old clients.
alter function public.update_member_profile(uuid,text,text,text,text,text,text,text) rename to update_member_profile_without_role;
alter function public.update_member_profile_without_role(uuid,text,text,text,text,text,text,text) set schema club_private;
revoke all on function club_private.update_member_profile_without_role(uuid,text,text,text,text,text,text,text) from public,anon,authenticated;
create function public.update_member_profile(target_member uuid,full_name text,phone_number text,contact_name text,contact_relationship text,contact_phone text,bio_text text,expected_version text,new_role text default null) returns void
language plpgsql security definer set search_path='' as $$
declare stored_role text;
begin
 perform club_private.lock_role_edit();
 perform club_private.update_member_profile_without_role(target_member,full_name,phone_number,contact_name,contact_relationship,contact_phone,bio_text,expected_version);
 if new_role is null then return; end if;
 if new_role not in ('default','priority','manager','admin') then
  raise exception 'Choose member, priority, manager or admin.' using errcode='22023'; end if;
 select case when exists(select 1 from club_private.officers o where o.user_id=target_member) then 'admin'
  else coalesce((select r.role from club_private.member_roles r where r.member_id=target_member),'default') end into stored_role;
 if new_role=stored_role then return; end if;
 if target_member=auth.uid() then
  raise exception 'Another admin must change your role.' using errcode='22023'; end if;
 if new_role='admin' then
  insert into club_private.officers(user_id) values(target_member) on conflict do nothing;
 else
  delete from club_private.officers where user_id=target_member;
 end if;
 if new_role in ('default','admin') then
  delete from club_private.member_roles where member_id=target_member;
 else
  insert into club_private.member_roles(member_id,role,assigned_by) values(target_member,new_role,auth.uid())
  on conflict(member_id) do update set role=excluded.role,assigned_by=excluded.assigned_by,updated_at=clock_timestamp();
 end if;
end;
$$;
revoke all on function public.update_member_profile(uuid,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.update_member_profile(uuid,text,text,text,text,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
