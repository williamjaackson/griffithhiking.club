begin;

-- Provider names come from verified Azure identity data, never editable user metadata.
create or replace function public.update_my_profile(full_name text, phone_number text) returns void
language plpgsql security definer set search_path = '' as $$
declare identity jsonb; microsoft_name text;
begin
  identity := club_private.student_identity();
  if identity is null then raise exception 'A Griffith student Microsoft account is required.' using errcode = '42501'; end if;
  microsoft_name := nullif(btrim(identity->>'full_name'), '');
  if microsoft_name is not null and btrim(full_name) is distinct from microsoft_name then
    raise exception 'Your name is managed by Microsoft.' using errcode = '22023'; end if;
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
