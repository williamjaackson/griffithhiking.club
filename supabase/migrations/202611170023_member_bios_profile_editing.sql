begin;
create table club_private.member_bios (
 member_id uuid primary key references public.members(id) on delete cascade,
 bio text not null default '' check(length(bio)<=160),
 updated_by uuid references public.members(id) on delete set null,
 updated_at timestamptz not null default now()
);
alter table club_private.member_bios enable row level security;
revoke all on club_private.member_bios from public,anon,authenticated;

create function club_private.member_microsoft_name(target_member uuid) returns text
language sql stable security definer set search_path='' as $$
 select nullif(btrim(i.identity_data->>'full_name'),'') from auth.identities i
 where i.user_id=target_member and i.provider='azure'
 and i.identity_data->>'iss'='https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
 and i.identity_data->'custom_claims'->>'tid'='5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
 and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$' limit 1;
$$;
create function club_private.member_profile_version(target_member uuid) returns text
language sql stable security definer set search_path='' as $$
 select md5(jsonb_build_array(m.name,m.phone,m.phone_verified_at,
  (select to_jsonb(c) from club_private.emergency_contacts c where c.member_id=m.id),
  (select b.bio from club_private.member_bios b where b.member_id=m.id),
  club_private.member_microsoft_name(m.id))::text)
 from public.members m where m.id=target_member;
$$;
revoke all on function club_private.member_microsoft_name(uuid),club_private.member_profile_version(uuid) from public,anon,authenticated;

-- Preserve the existing profile authorisation and public statistics implementation.
alter function public.member_profile(uuid) rename to member_profile_without_bio;
alter function public.member_profile_without_bio(uuid) set schema club_private;
revoke all on function club_private.member_profile_without_bio(uuid) from public,anon,authenticated;
create function public.member_profile(target_member uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; microsoft_name text;
begin
 result:=club_private.member_profile_without_bio(target_member)||jsonb_build_object('bio',coalesce((select bio from club_private.member_bios where member_id=target_member),''));
 if club_private.is_officer() then
  microsoft_name:=club_private.member_microsoft_name(target_member);
  result:=result||jsonb_build_object('nameLocked',microsoft_name is not null,'managedName',microsoft_name,'editVersion',club_private.member_profile_version(target_member));
 end if;
 return result;
end;
$$;
revoke all on function public.member_profile(uuid) from public,anon;
grant execute on function public.member_profile(uuid) to authenticated;

create function public.update_member_profile(target_member uuid,full_name text,phone_number text,contact_name text,contact_relationship text,contact_phone text,bio_text text,expected_version text) returns void
language plpgsql security definer set search_path='' as $$
declare microsoft_name text; has_contact boolean;
begin
 if not club_private.is_officer() or not exists(select 1 from public.members m where m.id=auth.uid() and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
  raise exception 'Admin access required.' using errcode='42501'; end if;
 perform 1 from public.members m where m.id=target_member for update;
 if not found then raise exception 'Member unavailable.' using errcode='22023'; end if;
 if expected_version is null or expected_version is distinct from club_private.member_profile_version(target_member) then
  raise exception 'This profile changed. Reopen it before saving.' using errcode='40001'; end if;
 microsoft_name:=club_private.member_microsoft_name(target_member);
 if microsoft_name is not null and btrim(full_name) is distinct from microsoft_name then
  raise exception 'This name is managed by Microsoft.' using errcode='22023'; end if;
 if full_name is null or length(btrim(full_name)) not between 2 and 120 then raise exception 'Enter a full name (2–120 characters).' using errcode='22023'; end if;
 if phone_number is not null and phone_number !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Enter a phone number with its country code.' using errcode='22023'; end if;
 if length(coalesce(bio_text,''))>160 then raise exception 'Keep the bio to 160 characters.' using errcode='22023'; end if;
 has_contact:=contact_name is not null or contact_relationship is not null or contact_phone is not null;
 if has_contact then
  if contact_name is null or length(btrim(contact_name)) not between 2 and 120 then raise exception 'Enter the emergency contact’s full name.' using errcode='22023'; end if;
  if contact_relationship is null or length(btrim(contact_relationship)) not between 2 and 80 then raise exception 'Enter the emergency contact’s relationship.' using errcode='22023'; end if;
  if contact_phone is null or contact_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Enter the emergency contact’s phone number with its country code.' using errcode='22023'; end if;
 elsif exists(select 1 from club_private.emergency_contacts where member_id=target_member) then
  raise exception 'An emergency contact is required.' using errcode='22023';
 end if;
 update public.members set name=btrim(full_name),phone=phone_number,
  phone_verified_at=case when phone is not distinct from phone_number then phone_verified_at else null end where id=target_member;
 if has_contact then
  insert into club_private.emergency_contacts(member_id,name,relationship,phone)
  values(target_member,btrim(contact_name),btrim(contact_relationship),contact_phone)
  on conflict(member_id) do update set name=excluded.name,relationship=excluded.relationship,phone=excluded.phone;
 end if;
 insert into club_private.member_bios(member_id,bio,updated_by) values(target_member,btrim(coalesce(bio_text,'')),auth.uid())
 on conflict(member_id) do update set bio=excluded.bio,updated_by=excluded.updated_by,updated_at=clock_timestamp();
end;
$$;
revoke all on function public.update_member_profile(uuid,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.update_member_profile(uuid,text,text,text,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
