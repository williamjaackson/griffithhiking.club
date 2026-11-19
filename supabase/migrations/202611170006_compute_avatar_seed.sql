begin;

-- Derive avatars on reads. No stored seed or email synchronization is needed.
drop trigger set_member_avatar_seed on public.members;
drop trigger sync_member_avatar_seed on auth.users;
drop function club_private.set_member_avatar_seed();
drop function club_private.sync_member_avatar_seed();
alter table public.members drop column avatar_seed;

create function public.avatar_seed(member public.members) returns text
language sql stable security definer set search_path = '' as $$
  select club_private.email_avatar_seed(u.email) from auth.users u
  where u.id = member.id
    and club_private.student_identity() is not null
    and (u.id = (select auth.uid()) or club_private.is_officer());
$$;
revoke all on function public.avatar_seed(public.members) from public, anon;
grant execute on function public.avatar_seed(public.members) to authenticated;

create or replace function public.app_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'eligible', club_private.student_identity() is not null,
    'suggested_name', nullif(btrim(club_private.student_identity()->>'full_name'), ''),
    'is_officer', club_private.is_officer(),
    'member', (select to_jsonb(m) || jsonb_build_object('avatar_seed', public.avatar_seed(m))
      from public.members m
      where m.id = (select auth.uid()) and club_private.student_identity() is not null)
  );
$$;

notify pgrst, 'reload schema';
commit;
