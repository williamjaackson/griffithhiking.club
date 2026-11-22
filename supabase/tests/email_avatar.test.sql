begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();
select is(club_private.email_avatar_seed('  Student.Test@GriffithUni.edu.au  '), '4ea9f543f00cbf6c7abcc4f562b1a118232a1dcf67cdd8a5125e9a92895fac8d', 'email seed is SHA-256 of griffithhiking.club~ plus normalized email');
select is(club_private.email_avatar_seed(null), null::text, 'missing email has no seed');
select is(club_private.email_avatar_seed('  '), null::text, 'empty email has no seed');
select ok(to_regclass('club_private.member_avatar_seeds') is not null, 'avatar hashes are stored in a private table');
select is((select count(*)::int from pg_trigger where tgname in ('store_member_avatar_seed','update_member_avatar_seed')),2,'new members and email changes maintain stored hashes');
insert into auth.users(id,email) values
('00000000-0000-4000-8000-000000000301','Student.Test@GriffithUni.edu.au'),
('00000000-0000-4000-8000-000000000302','other.student@griffithuni.edu.au'),
('00000000-0000-4000-8000-000000000303','outsider@example.test');
insert into auth.identities(provider_id,user_id,provider,identity_data)
select id::text,id,'azure',jsonb_build_object(
 'iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0',
 'preferred_username',email,'full_name','Student Name',
 'custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text)
) from auth.users where id in ('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000302');
insert into public.members(id,name) values
('00000000-0000-4000-8000-000000000301','Student Name'),
('00000000-0000-4000-8000-000000000302','Other Student');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000301',true);
set local role authenticated;
select is((select public.avatar_seed(m) from public.members m where id=auth.uid()), '4ea9f543f00cbf6c7abcc4f562b1a118232a1dcf67cdd8a5125e9a92895fac8d', 'member reads stored avatar');
select is(public.app_account()->'member'->>'avatar_seed', '4ea9f543f00cbf6c7abcc4f562b1a118232a1dcf67cdd8a5125e9a92895fac8d', 'account response includes stored avatar');
select ok(not (public.app_account()->'member' ? 'email'), 'account response does not expose email');
select is(public.avatar_seed(jsonb_populate_record(null::public.members,'{"id":"00000000-0000-4000-8000-000000000302"}')),null::text,'member cannot compute another account avatar by supplying its ID');
reset role;
update auth.users set email='changed@griffithuni.edu.au' where id='00000000-0000-4000-8000-000000000301';
set local role authenticated;
select is(public.app_account()->'member'->>'avatar_seed',encode(sha256(convert_to('griffithhiking.club~changed@griffithuni.edu.au','UTF8')),'hex'),'email changes appear on next read from the stored hash');
reset role;
insert into club_private.officers(user_id) values ('00000000-0000-4000-8000-000000000301');
set local role authenticated;
select is((select public.avatar_seed(m) from public.members m where id='00000000-0000-4000-8000-000000000302'),encode(sha256(convert_to('griffithhiking.club~other.student@griffithuni.edu.au','UTF8')),'hex'),'officer list can include stored avatars');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000303',true);
set local role authenticated;
select is(public.avatar_seed(jsonb_populate_record(null::public.members,'{"id":"00000000-0000-4000-8000-000000000301"}')),null::text,'ineligible account cannot compute member avatars');
reset role;
select ok(not has_function_privilege('authenticated','club_private.email_avatar_seed(text)','EXECUTE'), 'raw email hash helper stays private');
select ok(not has_function_privilege('anon','public.avatar_seed(public.members)','EXECUTE'), 'anonymous avatar queries are blocked');
select ok(not has_table_privilege('authenticated','club_private.member_avatar_seeds','INSERT,UPDATE,DELETE'),'members cannot forge stored avatar hashes');
select is((select seed from club_private.member_avatar_seeds where member_id='00000000-0000-4000-8000-000000000301'),encode(sha256(convert_to('griffithhiking.club~changed@griffithuni.edu.au','UTF8')),'hex'),'email update persists the same deterministic seed');
delete from public.members where id='00000000-0000-4000-8000-000000000302';
select is((select count(*)::int from club_private.member_avatar_seeds where member_id='00000000-0000-4000-8000-000000000302'),0,'account deletion removes the stored hash');
select * from finish();
rollback;
