begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();
-- Fixtures are rolled back, and never deployed to the hosted database.
insert into auth.users(id,email,raw_user_meta_data) values
('00000000-0000-4000-8000-000000000001','s1111111@griffithuni.edu.au','{}'),
('00000000-0000-4000-8000-000000000002','s2222222@griffithuni.edu.au','{}'),
('00000000-0000-4000-8000-000000000003','officer@example.test','{}'),
('00000000-0000-4000-8000-000000000004','outsider@example.test','{"preferred_username":"s1111111@griffithuni.edu.au","is_officer":true}'),
('00000000-0000-4000-8000-000000000005','staff@griffith.edu.au','{}');
insert into auth.identities(provider_id,user_id,provider,identity_data)
select id::text,id,'azure',jsonb_build_object(
 'sub',id::text,'iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0',
 'preferred_username',case when id::text like '%000005' then 'staff@griffith.edu.au' else 's1234567@griffithuni.edu.au' end,
 'full_name',case when id::text like '%000002' then null else 'Microsoft Name' end,
 'custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text))
from auth.users where id::text in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000005');
insert into club_private.officers(user_id) values ('00000000-0000-4000-8000-000000000003');
insert into public.events(id,title,start_date,place,kind,published) values
('10000000-0000-4000-8000-000000000001','Published test','2027-01-01','Test park','hike',true),
('10000000-0000-4000-8000-000000000002','Draft test','2027-01-02','Test park','hike',false);

set local role anon;
select is((select count(*)::int from public.events where id::text like '10000000%'),1,'anonymous users see only published events');
select throws_ok('select * from public.members','42501',null,'anonymous users cannot read members');
select throws_ok('select public.app_account()','42501',null,'anonymous users cannot use account RPC');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
set local role authenticated;
select is(public.app_account()->>'eligible','false','editable user metadata cannot forge a student');
select throws_ok($$select public.complete_onboarding('Forged Student','+61412345678','Emergency Contact','Parent','+61400000000')$$,'42501',null,'outsider cannot onboard');
select throws_ok($$select public.set_membership('00000000-0000-4000-8000-000000000001','active',null)$$,'42501',null,'outsider cannot manage memberships');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
set local role authenticated;
select is(public.app_account()->>'eligible','false','Griffith staff identity is not a student');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select is(public.app_account()->>'eligible','true','verified Griffith student is eligible');
select lives_ok($$select public.complete_onboarding('Client Name','+61412345678','Emergency Contact','Parent','+61400000000')$$,'student can onboard');
select is((select name from public.members),'Microsoft Name','verified Microsoft name is preferred');
select is((select status from public.members),'active','onboarding activates membership');
select is((select phone_verified_at from public.members),null::timestamptz,'phone is explicitly unverified');
select throws_ok($$update public.members set status='active'$$,'42501',null,'member cannot change status directly');
select throws_ok($$update public.members set phone_verified_at=now()$$,'42501',null,'member cannot claim phone verification');
select throws_ok($$insert into club_private.officers(user_id) values (auth.uid())$$,'42501',null,'member cannot grant officer access');
select throws_ok($$insert into public.events(title,start_date,place,kind) values ('Forged event','2027-01-01','Park','hike')$$,'42501',null,'member cannot create an event');
select is((select count(*)::int from public.events where id='10000000-0000-4000-8000-000000000002'),0,'member cannot read draft by ID');
select throws_ok($$select public.update_my_profile('Microsoft Name','0412345678')$$,'22023',null,'server rejects noncanonical phone');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select lives_ok($$select public.complete_onboarding('Entered Name','+61498765432','Emergency Contact','Parent','+61400000000')$$,'missing Microsoft name can be entered');
select is((select name from public.members),'Entered Name','entered name persisted');
select is((select count(*)::int from public.members),1,'members only see their own record');
select is((select count(*)::int from public.members where id='00000000-0000-4000-8000-000000000001'),0,'other member cannot read by known ID');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
set local role authenticated;
select is(public.app_account()->>'is_officer','true','officer access is server assigned');
select is((select count(*)::int from public.members),2,'officer can list memberships');
select is((select count(*)::int from public.events where id::text like '10000000%'),2,'officer sees draft and published events');
select lives_ok($$update public.events set published=true where id='10000000-0000-4000-8000-000000000002'$$,'officer can publish');
select lives_ok($$select public.set_membership('00000000-0000-4000-8000-000000000001','revoked',null)$$,'officer can revoke membership');
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select lives_ok($$select public.complete_onboarding('Name','+61412345678','Emergency Contact','Parent','+61400000000')$$,'repeated onboarding is idempotent');
select is((select status from public.members),'revoked','repeated onboarding cannot reactivate membership');
select throws_ok($$select public.set_membership(auth.uid(),'active',null)$$,'42501',null,'member cannot reactivate via officer RPC');
reset role;
update public.members set phone_verified_at=now() where id='00000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select public.update_my_profile('Changed Name',null)$$,'22023','Your name is managed by Microsoft.','Microsoft name cannot be overridden even when skipping phone');
select lives_ok($$select public.update_my_profile('Microsoft Name','+61487654321')$$,'member can update own contact details');
select is((select name from public.members where id=auth.uid()),'Microsoft Name','profile keeps the verified Microsoft name');
select is((select phone_verified_at from public.members),null::timestamptz,'changing phone clears any old verification');
select lives_ok('select public.delete_my_account()','member can delete own account');
reset role;
select is((select count(*)::int from public.members where id='00000000-0000-4000-8000-000000000001'),0,'account deletion cascades membership');
select is((select count(*)::int from auth.users where id='00000000-0000-4000-8000-000000000002'),1,'deletion preserves other accounts');

-- A student-looking UPN in an untrusted tenant must fail closed.
update auth.identities set identity_data=jsonb_set(identity_data,'{custom_claims,tid}','"another-tenant"') where user_id='00000000-0000-4000-8000-000000000002';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select is(public.app_account()->>'eligible','false','student-looking UPN in another tenant is rejected');
select is((select count(*)::int from public.members),0,'untrusted identity loses member access');
reset role;
select * from finish();
rollback;
