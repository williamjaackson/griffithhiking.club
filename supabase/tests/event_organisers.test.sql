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
insert into public.events(id,title,start_date,place,kind,published,registration_mode) values
 ('10000000-0000-4000-8000-000000000901','Open hike',current_date+7,'Park','hike',true,'open'),
 ('10000000-0000-4000-8000-000000000902','Selection hike',current_date+7,'Park','hike',true,'approval'),
 ('10000000-0000-4000-8000-000000000903','Draft hike',current_date+7,'Park','hike',false,'open'),
 ('10000000-0000-4000-8000-000000000904','Past hike',current_date-7,'Park','hike',true,'open');
insert into club_private.event_meetups(event_id,meeting_point,time_label)
 select id,'https://maps.app.goo.gl/privatePin','Meet 6:45 am' from public.events where id::text like '10000000-0000-4000-8000-00000000090%';

set local role anon;
select throws_ok('select * from public.organiser_options()','42501',null,'anonymous cannot search organisers');
select throws_ok('select * from club_private.event_organisers','42501',null,'organiser relation is private');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select throws_ok('select * from public.organiser_options()','42501',null,'ordinary member cannot search member directory');
select throws_ok($$select public.save_app_event('{"organiser_id":"00000000-0000-4000-8000-000000000901"}')$$,'42501',null,'member cannot assign themselves as organiser');
select throws_ok($$select club_private.save_app_event('{}')$$,'42501',null,'internal save cannot bypass wrapper');
select is((select organiser from public.app_events('10000000-0000-4000-8000-000000000901')),null::jsonb,'legacy event has no invented organiser');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select is((select count(*)::int from public.organiser_options()),3,'admin may choose active members');
select is((select name from public.organiser_options('mEmBeR OnE')),'Member One','organiser search is case insensitive');
select is((select count(*)::int from public.organiser_options('%')),0,'search treats wildcard characters literally');
select is((select to_jsonb(o) ? 'phone' from public.organiser_options('Member One') o),false,'search does not expose phone numbers');
select set_config('test.organiser_payload',jsonb_build_object('title','Organised hike','start_date',(current_date+8)::text,'place','Park','kind','hike','published',true,'registration_mode','approval','meeting_point','https://maps.app.goo.gl/private')::text,true);
select set_config('test.organiser_event',public.save_app_event(current_setting('test.organiser_payload')::jsonb || '{"published":false}')::text,true);
select public.publish_app_event(current_setting('test.organiser_payload')::jsonb || '{"published":false}',current_setting('test.organiser_event')::uuid,(select updated_at from public.app_events(current_setting('test.organiser_event')::uuid,true)));
select is((select organiser->>'id' from public.app_events(current_setting('test.organiser_event')::uuid)),auth.uid()::text,'new hike defaults to creator');
select is((select organiser->>'role' from public.app_events(current_setting('test.organiser_event')::uuid)),'admin','organiser includes admin accessory role');
select is((select organiser->>'avatar_seed' from public.app_events(current_setting('test.organiser_event')::uuid)),(select public.avatar_seed(m) from public.members m where id=auth.uid()),'organiser avatar uses existing email hash');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select lives_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000901'),current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz)$$,'admin can change organiser');
select is((select organiser->>'name' from public.app_events(current_setting('test.organiser_event')::uuid)),'Member One','changed organiser is returned');
select is((select meeting_point from public.app_events(current_setting('test.organiser_event')::uuid)),'','displaying organiser does not reveal meetup');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select lives_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb,current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz)$$,'older client may edit without organiser field');
select is((select organiser->>'name' from public.app_events(current_setting('test.organiser_event')::uuid)),'Member One','older clients preserve existing organiser');
select throws_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000902'),current_setting('test.organiser_event')::uuid,'2000-01-01')$$,'40001',null,'organiser changes respect event version');
select is((select organiser->>'name' from public.app_events(current_setting('test.organiser_event')::uuid)),'Member One','stale change is atomic and preserves organiser');
select throws_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000904'))$$,'22023',null,'non-member cannot be organiser');
reset role;
update public.members set status='revoked' where id='00000000-0000-4000-8000-000000000901';
set local role authenticated;
select is((select count(*)::int from public.organiser_options('Member One')),0,'inactive members are excluded from choices');
select throws_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000901'))$$,'22023',null,'new assignment cannot choose inactive member');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select lives_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000901'),current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz)$$,'unchanged historical organiser remains editable');
select public.set_member_role('00000000-0000-4000-8000-000000000902','manager');
select is((select role from public.organiser_options('Member Two')),'manager','manager accessory role appears in picker');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000902'),current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is((select organiser->>'role' from public.app_events(current_setting('test.organiser_event')::uuid)),'manager','published organiser is visible without registration');
select is((select organiser ? 'phone' or organiser ? 'number' or organiser ? 'email' from public.app_events(current_setting('test.organiser_event')::uuid)),false,'organiser exposes no phone, email or membership number');
select lives_ok('select * from public.organiser_options()','manager can search organiser candidates');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select lives_ok($$select public.save_app_event(current_setting('test.organiser_payload')::jsonb,current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz)$$,'manager role grants live event editing');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id',null),current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz);
select is((select organiser from public.app_events(current_setting('test.organiser_event')::uuid)),null::jsonb,'admin can clear organiser');
select set_config('test.organiser_version',(select updated_at::text from public.app_events(current_setting('test.organiser_event')::uuid)),true);
select public.save_app_event(current_setting('test.organiser_payload')::jsonb || jsonb_build_object('organiser_id','00000000-0000-4000-8000-000000000902'),current_setting('test.organiser_event')::uuid,current_setting('test.organiser_version')::timestamptz);
reset role;
delete from auth.users where id='00000000-0000-4000-8000-000000000902';
set local role authenticated;
select is((select organiser from public.app_events(current_setting('test.organiser_event')::uuid)),null::jsonb,'deleted account is removed from organiser display');
select is((select count(*)::int from public.app_events(current_setting('test.organiser_event')::uuid)),1,'deleting organiser does not delete hike');
reset role;
select * from finish();
rollback;
