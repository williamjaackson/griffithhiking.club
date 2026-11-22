begin;
create table club_private.emergency_contacts (
 member_id uuid primary key references public.members(id) on delete cascade,
 name text not null check (length(btrim(name)) between 2 and 120),
 relationship text not null check (length(btrim(relationship)) between 2 and 80),
 phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$')
);
alter table club_private.emergency_contacts enable row level security;
revoke all on club_private.emergency_contacts from public,anon,authenticated;

-- Keep profile creation internal; new onboarding saves the contact atomically.
alter function public.complete_onboarding(text,text) set schema club_private;
revoke all on function club_private.complete_onboarding(text,text) from public,anon,authenticated;

create function club_private.save_emergency_contact(contact_name text,contact_relationship text,contact_phone text,replace_existing boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if contact_name is null or length(btrim(contact_name)) not between 2 and 120 then
   raise exception 'Enter your emergency contact’s full name.' using errcode='22023'; end if;
 if contact_relationship is null or length(btrim(contact_relationship)) not between 2 and 80 then
   raise exception 'Enter your relationship to the emergency contact.' using errcode='22023'; end if;
 if contact_phone is null or contact_phone !~ '^\+[1-9][0-9]{7,14}$' then
   raise exception 'Enter the emergency contact’s phone number with its country code.' using errcode='22023'; end if;
 insert into club_private.emergency_contacts(member_id,name,relationship,phone)
 values(auth.uid(),btrim(contact_name),btrim(contact_relationship),contact_phone)
 on conflict(member_id) do update set name=excluded.name,relationship=excluded.relationship,phone=excluded.phone
 where replace_existing;
end;
$$;
revoke all on function club_private.save_emergency_contact(text,text,text,boolean) from public,anon,authenticated;

create function public.complete_onboarding(full_name text,phone_number text,contact_name text,contact_relationship text,contact_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform club_private.complete_onboarding(full_name,phone_number);
 perform club_private.save_emergency_contact(contact_name,contact_relationship,contact_phone,false);
end;
$$;

create function public.update_my_profile(full_name text,phone_number text,contact_name text,contact_relationship text,contact_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform public.update_my_profile(full_name,phone_number);
 perform club_private.save_emergency_contact(contact_name,contact_relationship,contact_phone,true);
end;
$$;

create or replace function public.app_account() returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object(
   'eligible', club_private.student_identity() is not null,
   'suggested_name', nullif(btrim(club_private.student_identity()->>'full_name'), ''),
   'is_officer', club_private.is_officer(),
   'member', (select to_jsonb(m) || jsonb_build_object('avatar_seed', public.avatar_seed(m))
     from public.members m where m.id=auth.uid() and club_private.student_identity() is not null),
   'emergency_contact', (select jsonb_build_object('name',c.name,'relationship',c.relationship,'phone',c.phone)
     from club_private.emergency_contacts c where c.member_id=auth.uid() and club_private.student_identity() is not null)
 );
$$;
revoke all on function public.complete_onboarding(text,text,text,text,text),public.update_my_profile(text,text,text,text,text) from public,anon;
grant execute on function public.complete_onboarding(text,text,text,text,text),public.update_my_profile(text,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
