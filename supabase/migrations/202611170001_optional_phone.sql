begin;

-- A member may explicitly skip phone collection during onboarding.
alter table public.members alter column phone drop not null;
alter table public.members add constraint members_verified_phone_requires_number
  check (phone_verified_at is null or phone is not null);

create or replace function public.complete_onboarding(full_name text, phone_number text) returns void
language plpgsql security definer set search_path = '' as $$
declare identity jsonb; chosen_name text;
begin
  identity := club_private.student_identity();
  if identity is null then raise exception 'A Griffith student Microsoft account is required.' using errcode = '42501'; end if;
  chosen_name := coalesce(nullif(btrim(identity->>'full_name'), ''), nullif(btrim(full_name), ''));
  if chosen_name is null or length(chosen_name) not between 2 and 120 then
    raise exception 'Enter your full name (2–120 characters).' using errcode = '22023'; end if;
  if phone_number is not null and phone_number !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a phone number with its country code.' using errcode = '22023'; end if;
  -- A repeated request must not reactivate revoked/expired membership or change
  -- an existing profile. Profile edits use their own explicit operation.
  insert into public.members (id, name, phone) values (auth.uid(), chosen_name, phone_number)
    on conflict (id) do nothing;
end;
$$;
create or replace function public.update_my_profile(full_name text, phone_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if club_private.student_identity() is null then raise exception 'A Griffith student Microsoft account is required.' using errcode = '42501'; end if;
  if full_name is null or length(btrim(full_name)) not between 2 and 120 then
    raise exception 'Enter your full name (2–120 characters).' using errcode = '22023'; end if;
  if phone_number is not null and phone_number !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a phone number with its country code.' using errcode = '22023'; end if;
  update public.members set name = btrim(full_name), phone = phone_number,
    phone_verified_at = case when phone is not distinct from phone_number then phone_verified_at else null end
    where id = auth.uid();
  if not found then raise exception 'Complete onboarding first.' using errcode = '22023'; end if;
end;
$$;
commit;
