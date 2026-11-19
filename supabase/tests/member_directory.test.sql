begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000901','one@griffithuni.edu.au'),
 ('00000000-0000-4000-8000-000000000902','two@griffithuni.edu.au'),
 ('00000000-0000-4000-8000-000000000903','officer@griffithuni.edu.au'),
 ('00000000-0000-4000-8000-000000000904','outsider@example.test');
insert into auth.identities(provider_id,user_id,provider,identity_data)
 select id::text,id,'azure',jsonb_build_object('iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0',
 'preferred_username',email,'full_name','Test Member',
 'custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text))
 from auth.users where id::text in ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000903');
insert into public.members(id,name,phone) values
 ('00000000-0000-4000-8000-000000000901','Member One',null),
 ('00000000-0000-4000-8000-000000000902','Member Two',null),
 ('00000000-0000-4000-8000-000000000903','Officer',null);
insert into club_private.officers(user_id) values ('00000000-0000-4000-8000-000000000903');
insert into auth.users(id,email)
 select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'sample'||n||'@example.test' from generate_series(1,65) n;
insert into public.members(id,name,phone)
 select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'Sample '||lpad(n::text,3,'0'),null from generate_series(1,65) n;
insert into club_private.member_roles(member_id,role) values
 ('00000000-0000-4000-8000-000000000902','manager');
update public.members set status='expired' where id='20000000-0000-4000-8000-000000000001';
set local role anon;
select throws_ok('select public.member_directory()','42501',null,'anonymous cannot read directory');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select throws_ok('select public.member_directory()','42501',null,'ordinary members cannot read directory');
reset role;
insert into club_private.member_roles(member_id,role) values('00000000-0000-4000-8000-000000000901','priority');
set local role authenticated;
select throws_ok('select public.member_directory()','42501',null,'priority alone cannot read directory');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is((public.member_directory()->>'total_count')::int,68,'manager sees total across all membership statuses');
select is((public.member_directory()->>'matching_count')::int,68,'empty search matches everyone');
select is(jsonb_array_length(public.member_directory()->'members'),50,'first page is bounded');
select is(jsonb_array_length(public.member_directory('',50)->'members'),18,'remaining members are available on next page');
select is(jsonb_array_length(public.member_directory('',100)->'members'),0,'end of directory returns an empty page');
select is((select count(*)::int from jsonb_array_elements(public.member_directory()->'members') a join jsonb_array_elements(public.member_directory('',50)->'members') b on a->>'id'=b->>'id'),0,'pages do not duplicate members');
select is((public.member_directory(' mEmBeR OnE ')->>'matching_count')::int,1,'search trims and ignores case');
select is((public.member_directory('Member One')->>'total_count')::int,68,'search retains overall member count');
select is(public.member_directory('Member One')->'members'->0->>'name','Member One','search returns matching names');
select is((public.member_directory('%')->>'matching_count')::int,0,'wildcards are literal search text');
select is(public.member_directory('Sample 001')->'members'->0->>'name','Sample 001','expired memberships are included');
select is(public.member_directory('Officer')->'members'->0->>'role','admin','admin crown role is returned');
select is(public.member_directory('Member Two')->'members'->0->>'role','manager','manager hat role is returned');
select is(public.member_directory('Member One')->'members'->0->>'role','priority','priority bolt role is returned');
select is((select array_agg(k order by k) from jsonb_object_keys(public.member_directory()->'members'->0) k),array['avatar_seed','id','name','role'],'directory exposes only profile display fields');
select is((select count(*)::int from public.members),1,'manager still cannot query other raw member records');
select throws_ok($$select public.set_member_role(auth.uid(),'priority')$$,'42501',null,'directory access does not grant role-management access');
select throws_ok($$select public.save_app_event('{"published":true}')$$,'42501',null,'directory access does not grant publishing access');
select throws_ok($$select public.member_directory('',-1)$$,'22023',null,'negative offsets are rejected');
select throws_ok($$select public.member_directory('',0,51)$$,'22023',null,'oversized pages are rejected');
select throws_ok($$select public.member_directory(repeat('x',121))$$,'22023',null,'oversized search strings are rejected');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select is((public.member_directory()->>'total_count')::int,68,'admin can read the same directory');
select public.set_member_role('00000000-0000-4000-8000-000000000902','default');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select throws_ok('select public.member_directory()','42501',null,'removed manager loses directory access immediately');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000904',true);
set local role authenticated;
select throws_ok('select public.member_directory()','42501',null,'unverified identity cannot read directory');
reset role;
select * from finish();
rollback;
