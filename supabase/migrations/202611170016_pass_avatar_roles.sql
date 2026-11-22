begin;
-- The role is a signed appearance snapshot, never an authorisation source.
-- NULL marks pre-role passes; they remain valid and renew on next online fetch.
alter table club_private.trail_passes add column avatar_role text
 check(avatar_role is null or avatar_role in ('default','admin','manager','priority'));

create or replace function public.prepare_my_trail_pass() returns jsonb
language plpgsql security definer set search_path='' as $$
declare pass club_private.trail_passes; signing_id text; seconds bigint:=floor(extract(epoch from now())); expiry bigint; member public.members; avatar text; accessory_role text:=club_private.member_role();
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith account.' using errcode='42501'; end if;
 select * into member from public.members m where m.id=auth.uid() for update;
 if not found or member.status<>'active' or member.valid_until<(now() at time zone 'Australia/Brisbane')::date then
  raise exception 'An active membership is required.' using errcode='42501'; end if;
 select seed into avatar from club_private.member_avatar_seeds where member_id=auth.uid();
 expiry:=seconds+90*86400;
 if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
 select p.* into pass from club_private.trail_passes p join club_private.trail_signing_keys k on k.id=p.key_id
 where p.member_id=auth.uid() and p.avatar_seed is not distinct from avatar and p.avatar_role=accessory_role and p.revoked_at is null and k.revoked_at is null
 and p.expires_at>seconds and (p.expires_at>seconds+7*86400 or p.expires_at>=expiry-60) order by p.issued_at desc limit 1;
 if not found then
  select id into signing_id from club_private.trail_signing_keys where issuing and revoked_at is null;
  if signing_id is null then raise exception 'Trail pass signing is not configured.' using errcode='55000'; end if;
  expiry:=seconds+90*86400;
  if member.valid_until is not null then expiry:=least(expiry,extract(epoch from ((member.valid_until+1)::timestamp at time zone 'Australia/Brisbane'))::bigint); end if;
  insert into club_private.trail_passes(member_id,key_id,issued_at,expires_at,avatar_seed,avatar_role)
  values(auth.uid(),signing_id,seconds,expiry,avatar,accessory_role) returning * into pass;
 end if;
 return jsonb_build_object('kid',pass.key_id,'barcode',pass.barcode,'claims',jsonb_strip_nulls(jsonb_build_object('sub',pass.member_id,'jti',pass.id,'iat',pass.issued_at,'exp',pass.expires_at,'av',pass.avatar_seed,'role',pass.avatar_role)));
end;
$$;
revoke all on function public.prepare_my_trail_pass() from public,anon;
grant execute on function public.prepare_my_trail_pass() to authenticated;

notify pgrst,'reload schema';
commit;
