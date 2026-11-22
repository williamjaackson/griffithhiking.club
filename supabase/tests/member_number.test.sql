begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();
select is((select data_type from information_schema.columns where table_schema='public' and table_name='members' and column_name='number'),'text','membership number is text');
select is((select is_identity from information_schema.columns where table_schema='public' and table_name='members' and column_name='number'),'NO','membership number is not a sequence');
insert into auth.users(id,email) values ('00000000-0000-4000-8000-000000000401','number.test@griffithuni.edu.au');
insert into auth.identities(provider_id,user_id,provider,identity_data) values (
'00000000-0000-4000-8000-000000000401','00000000-0000-4000-8000-000000000401','azure',
'{"iss":"https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0","preferred_username":"number.test@griffithuni.edu.au","full_name":"Number Test","custom_claims":{"tid":"5a7cc8ab-a4dc-4f9b-bf60-66714049ad62","oid":"00000000-0000-4000-8000-000000000401"}}');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000401',true);
set local role authenticated;
select lives_ok($$select public.complete_onboarding(null,null,'Emergency Contact','Parent','+61400000000')$$,'onboarding generates a random number');
select matches((select number from public.members),'^GHC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$','new membership has a short GHC ID');
select set_config('test.original_number',(select number from public.members),true);
select lives_ok($$select public.update_my_profile('Number Test','+61412345678')$$,'profile can be edited');
select lives_ok($$select public.complete_onboarding(null,null,'Emergency Contact','Parent','+61400000000')$$,'onboarding may be repeated');
select is((select number from public.members),current_setting('test.original_number'),'number stays stable across saves and retries');
select throws_ok($$update public.members set number='GHC-0000-0000-0000'$$,'42501',null,'member cannot choose their own number');
reset role;
select is((select count(distinct club_private.new_member_number())::int from generate_series(1,1000)),1000,'independent random numbers are generated');
select * from finish();
rollback;
