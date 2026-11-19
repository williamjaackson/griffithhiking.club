begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();
insert into auth.users(id,email) values
('00000000-0000-4000-8000-000000000201','student.test@griffithuni.edu.au'),
('00000000-0000-4000-8000-000000000202','outsider@example.test');
insert into auth.identities(provider_id,user_id,provider,identity_data) values (
 '00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000201','azure',
 '{"iss":"https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0","preferred_username":"student.test@griffithuni.edu.au","full_name":null,"custom_claims":{"tid":"5a7cc8ab-a4dc-4f9b-bf60-66714049ad62","oid":"00000000-0000-4000-8000-000000000201"}}'
);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000201',true);
set local role authenticated;
select throws_ok($$select public.complete_onboarding('Student Name','','Emergency Contact','Parent','+61400000000')$$,'22023',null,'empty strings are not stored as phone numbers');
select lives_ok($$select public.complete_onboarding('Student Name',null,'Emergency Contact','Parent','+61400000000')$$,'student can explicitly skip phone collection');
select is((select phone from public.members),null::text,'skipping stores SQL null');
select is((select status from public.members),'active','skipping creates active membership');
select lives_ok($$select public.update_my_profile('Updated Name',null)$$,'member without a number can edit their name');
select is((select name from public.members),'Updated Name','name edit is persisted');
select throws_ok($$select public.update_my_profile('Name','invalid')$$,'22023',null,'optional phone still rejects malformed values');
select lives_ok($$select public.update_my_profile('Updated Name','+61412345678')$$,'member can add a number later');
reset role;
update public.members set phone_verified_at=now() where id='00000000-0000-4000-8000-000000000201';
set local role authenticated;
select lives_ok($$select public.update_my_profile('Another Name','+61412345678')$$,'name change preserves a valid phone');
select isnt((select phone_verified_at from public.members),null::timestamptz,'unchanged number keeps verification');
select lives_ok($$select public.update_my_profile('Another Name',null)$$,'member can remove their number');
select is((select phone_verified_at from public.members),null::timestamptz,'removing the number clears verification');
reset role;
update public.members set status='revoked' where id='00000000-0000-4000-8000-000000000201';
set local role authenticated;
select lives_ok($$select public.complete_onboarding('Student Name',null,'Emergency Contact','Parent','+61400000000')$$,'repeated skip is idempotent');
select is((select status from public.members),'revoked','skipping again does not reactivate a revoked membership');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000202',true);
set local role authenticated;
select throws_ok($$select public.complete_onboarding('Outsider',null,'Emergency Contact','Parent','+61400000000')$$,'42501',null,'skip cannot bypass student identity checks');
reset role;
select * from finish();
rollback;
