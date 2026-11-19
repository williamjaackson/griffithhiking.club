begin;

create function club_private.new_member_number() returns text
language sql volatile set search_path = '' as $$
  select 'GHC-' || substr(code,1,4) || '-' || substr(code,5,4) || '-' || substr(code,9,4)
  from (select upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) as code) generated;
$$;
revoke all on function club_private.new_member_number() from public, anon, authenticated;

alter table public.members alter column number drop identity;
alter table public.members alter column number type text using club_private.new_member_number();
alter table public.members alter column number set default club_private.new_member_number();
alter table public.members add constraint member_number_format
  check (number ~ '^GHC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$');

notify pgrst, 'reload schema';
commit;
