begin;

-- Use the club's fixed salt for every email-derived avatar seed.
create or replace function club_private.email_avatar_seed(email text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to('griffithhiking.club~' || nullif(lower(btrim(email)), ''), 'UTF8')), 'hex');
$$;

update public.members m set avatar_seed = club_private.email_avatar_seed(u.email)
  from auth.users u where u.id = m.id;

commit;
