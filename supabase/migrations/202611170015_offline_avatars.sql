begin;

create table club_private.member_avatar_seeds (
 member_id uuid primary key references public.members(id) on delete cascade on update cascade,
 seed text check(seed is null or seed ~ '^[0-9a-f]{64}$')
);
alter table club_private.member_avatar_seeds enable row level security;
revoke all on club_private.member_avatar_seeds from public,anon,authenticated;

create function club_private.store_member_avatar_seed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into club_private.member_avatar_seeds(member_id,seed)
 select new.id,club_private.email_avatar_seed(u.email) from auth.users u where u.id=new.id
 on conflict(member_id) do update set seed=excluded.seed;
 return new;
end;
$$;
create trigger store_member_avatar_seed after insert or update of id on public.members
 for each row execute function club_private.store_member_avatar_seed();
create function club_private.update_member_avatar_seed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update club_private.member_avatar_seeds set seed=club_private.email_avatar_seed(new.email) where member_id=new.id;
 return new;
end;
$$;
create trigger update_member_avatar_seed after update of email on auth.users
 for each row when (old.email is distinct from new.email) execute function club_private.update_member_avatar_seed();
revoke all on function club_private.store_member_avatar_seed(),club_private.update_member_avatar_seed() from public,anon,authenticated;
insert into club_private.member_avatar_seeds(member_id,seed)
 select m.id,club_private.email_avatar_seed(u.email) from public.members m join auth.users u on u.id=m.id;

-- Existing account/directory/event/roster responses keep the same avatar_seed field.
-- Read stored values only within the profiles the caller is allowed to see.
create or replace function public.avatar_seed(member public.members) returns text
language sql stable security definer set search_path='' as $$
 select a.seed from club_private.member_avatar_seeds a
 where a.member_id=member.id and club_private.student_identity() is not null
 and (member.id=auth.uid() or club_private.is_officer()
  or exists(select 1 from club_private.member_roles where member_id=auth.uid() and role='manager')
  or exists(select 1 from club_private.event_organisers o join public.events e on e.id=o.event_id where o.member_id=member.id and e.published)
  or exists(select 1 from club_private.event_registrations r where r.member_id=member.id and r.status='confirmed' and club_private.can_check_in(r.event_id)));
$$;

-- Passes snapshot the hash when issued. Old signed barcodes remain valid offline;
-- the next online refresh issues a new canonical barcode containing the seed.
alter table club_private.trail_passes add column avatar_seed text
 check(avatar_seed is null or avatar_seed ~ '^[0-9a-f]{64}$');

create or replace function public.prepare_my_trail_pass() returns jsonb
language plpgsql security definer set search_path='' as $$
declare pass club_private.trail_passes; signing_id text; seconds bigint:=floor(extract(epoch from now())); expiry bigint; member public.members; avatar text;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 select * into member from public.members m where m.id=auth.uid() for update;
 if not found or member.status<>'active' or member.valid_until<(now() at time zone 'Australia/Brisbane')::date then
  raise exception 'An active membership is required.' using errcode='42501'; end if;
 select seed into avatar from club_private.member_avatar_seeds where member_id=auth.uid();
 expiry:=seconds+90*86400;
 if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
 select p.* into pass from club_private.trail_passes p join club_private.trail_signing_keys k on k.id=p.key_id
 where p.member_id=auth.uid() and p.avatar_seed is not distinct from avatar and p.revoked_at is null and k.revoked_at is null
 and p.expires_at>seconds and (p.expires_at>seconds+7*86400 or p.expires_at>=expiry-60) order by p.issued_at desc limit 1;
 if not found then
  select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
  if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
  expiry:=seconds+90*86400;
  if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
  insert into club_private.trail_passes(member_id,key_id,issued_at,expires_at,avatar_seed)
  values(auth.uid(),signing_id,seconds,expiry,avatar) returning * into pass;
 end if;
 return jsonb_build_object('kid',pass.key_id,'barcode',pass.barcode,'claims',jsonb_strip_nulls(jsonb_build_object('sub',pass.member_id,'jti',pass.id,'iat',pass.issued_at,'exp',pass.expires_at,'av',pass.avatar_seed)));
end;
$$;
revoke all on function public.prepare_my_trail_pass() from public,anon;
grant execute on function public.prepare_my_trail_pass() to authenticated;

notify pgrst,'reload schema';
commit;
