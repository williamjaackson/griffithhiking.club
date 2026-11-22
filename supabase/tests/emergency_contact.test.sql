begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000a01','contact.test@griffithuni.edu.au'),
 ('00000000-0000-4000-8000-000000000a02','other.test@griffithuni.edu.au'),
 ('00000000-0000-4000-8000-000000000a03','outsider@example.test');
insert into auth.identities(provider_id,user_id,provider,identity_data)
select id::text,id,'azure',jsonb_build_object('iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0','preferred_username',email,'full_name','Student Test','custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id))
from auth.users where id in ('00000000-0000-4000-8000-000000000a01','00000000-0000-4000-8000-000000000a02');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000a01',true);
set local role authenticated;
select throws_ok($$select public.complete_onboarding(null,null,null,'Parent','+61400000000')$$,'22023',null,'contact name required');
select is((public.app_account()->'member'), 'null'::jsonb,'invalid contact rolls back membership creation');
select throws_ok($$select public.complete_onboarding(null,null,'Contact',null,'+61400000000')$$,'22023',null,'relationship required');
select throws_ok($$select public.complete_onboarding(null,null,'Contact','Parent','04bad')$$,'22023',null,'invalid emergency phone rejected');
select throws_ok($$select club_private.complete_onboarding(null,null)$$,'42501',null,'cannot bypass contact via internal onboarding');
select lives_ok($$select public.complete_onboarding(null,null,' Contact Name ',' Parent ','+61280000000')$$,'valid contact with landline and skipped personal phone');
select is(public.app_account()->'emergency_contact'->>'name','Contact Name','own contact is returned and trimmed');
select is(public.app_account()->'emergency_contact'->>'relationship','Parent','relationship trimmed');
select is(public.app_account()->'emergency_contact'->>'phone','+61280000000','phone retained');
select throws_ok('select * from club_private.emergency_contacts','42501',null,'raw contact table not exposed');
select lives_ok($$select public.complete_onboarding(null,null,'Replacement','Friend','+61411111111')$$,'onboarding retry safe');
select is(public.app_account()->'emergency_contact'->>'name','Contact Name','retry does not overwrite contact');
select throws_ok($$select public.update_my_profile('Forged Name',null,'New Contact','Friend','+61411111111')$$,'22023',null,'contact editing preserves Microsoft name rules');
select throws_ok($$select public.update_my_profile('Student Test','+61422222222','New Contact','Friend','bad')$$,'22023',null,'invalid contact prevents profile save');
select is((public.app_account()->'member'->>'phone'),null::text,'profile edit rolls back on invalid contact');
select lives_ok($$select public.update_my_profile('Student Test',null,'New Contact','Friend','+442071234567')$$,'profile and international contact update together');
select is(public.app_account()->'emergency_contact'->>'name','New Contact','edited contact persists');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000a02',true);
insert into public.members(id,name,phone,status) values ('00000000-0000-4000-8000-000000000a02','Student Test',null,'revoked');
set local role authenticated;
select is(public.app_account()->'emergency_contact','null'::jsonb,'other member cannot see first member contact');
select lives_ok($$select public.complete_onboarding(null,null,'Legacy Contact','Partner','+61400000000')$$,'existing member can add missing contact');
select is(public.app_account()->'member'->>'status','revoked','adding missing contact does not reactivate membership');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000a03',true);
set local role authenticated;
select throws_ok($$select public.complete_onboarding('Outsider',null,'Contact','Parent','+61400000000')$$,'42501',null,'outsider cannot onboard');
reset role;
set local role anon;
select throws_ok($$select public.complete_onboarding('Outsider',null,'Contact','Parent','+61400000000')$$,'42501',null,'anonymous cannot onboard');
reset role;
delete from public.members where id='00000000-0000-4000-8000-000000000a01';
select is((select count(*) from club_private.emergency_contacts where member_id='00000000-0000-4000-8000-000000000a01'),0::bigint,'contact removed with member');
select * from finish();
rollback;
