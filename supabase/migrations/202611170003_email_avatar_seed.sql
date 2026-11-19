begin;

-- Share only a deterministic hash with the app; keep emails in auth.users.
alter table public.members add column avatar_seed text
  check (avatar_seed is null or avatar_seed ~ '^[0-9a-f]{64}$');

create function club_private.email_avatar_seed(email text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(nullif(lower(btrim(email)), ''), 'UTF8')), 'hex');
$$;

create function club_private.set_member_avatar_seed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select club_private.email_avatar_seed(u.email) into new.avatar_seed
    from auth.users u where u.id = new.id;
  return new;
end;
$$;
create trigger set_member_avatar_seed before insert or update of id, avatar_seed on public.members
for each row execute function club_private.set_member_avatar_seed();

create function club_private.sync_member_avatar_seed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.members set avatar_seed = club_private.email_avatar_seed(new.email)
    where id = new.id;
  return new;
end;
$$;
create trigger sync_member_avatar_seed after update of email on auth.users
for each row when (old.email is distinct from new.email)
execute function club_private.sync_member_avatar_seed();

revoke all on function club_private.email_avatar_seed(text),
  club_private.set_member_avatar_seed(), club_private.sync_member_avatar_seed()
  from public, anon, authenticated;

-- Backfill existing profiles with the same rule used for new members.
update public.members m set avatar_seed = club_private.email_avatar_seed(u.email)
  from auth.users u where u.id = m.id;

commit;
