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
select is((select count(*)::int from information_schema.columns where table_schema='public' and table_name='events' and column_name in ('meeting_point','time_label')),0,'meetup details are not public columns');
set local role anon;
select throws_ok('select * from club_private.event_meetups','42501',null,'anonymous cannot fetch meetup table');
select throws_ok('select * from public.app_events()','42501',null,'anonymous cannot use personalized events');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select is((select time_label from public.app_events('10000000-0000-4000-8000-000000000901')),'','time is withheld before registration');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000901',true)),'','member cannot use officer flag to reveal meeting pin');
select throws_ok('select * from club_private.event_meetups','42501',null,'member cannot query raw meetup data');
select throws_ok('select * from club_private.event_registrations','42501',null,'member cannot read others registrations');
select throws_ok($$select public.event_registrations('10000000-0000-4000-8000-000000000901')$$,'42501',null,'roster is officer-only');
select throws_ok($$select public.save_app_event('{}')$$,'42501',null,'member cannot edit events');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000903')$$,'22023',null,'draft cannot be registered');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000904')$$,'22023',null,'past registration is closed');
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'open registration works with optional phone');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000901')),'confirmed','open hike confirms immediately');
select is((select time_label from public.app_events('10000000-0000-4000-8000-000000000901')),'Meet 6:45 am','confirmed registration reveals time');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000901')),'https://maps.app.goo.gl/privatePin','confirmed registration reveals exact pin');
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'repeat registration is safe');
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000902')$$,'first applicant can request selection hike');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'pending','selection request is pending, not confirmed');
select is((select time_label from public.app_events('10000000-0000-4000-8000-000000000902')),'','pending applicant cannot read time');
select throws_ok($$select public.set_event_registration('10000000-0000-4000-8000-000000000902',auth.uid(),'confirmed')$$,'42501',null,'applicant cannot self-approve');
reset role;
select is((select count(*)::int from club_private.event_registrations where event_id='10000000-0000-4000-8000-000000000901'),1,'repeated requests never duplicate registration');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000901')),'','another member cannot inherit first member access');
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000902')$$,'second applicant requests selection hike');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select is((select count(*)::int from public.event_registrations('10000000-0000-4000-8000-000000000902')),2,'officer can review both applicants');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000903',true)),'https://maps.app.goo.gl/privatePin','officer editor can see draft meetup');
select set_config('test.created_hike',public.save_app_event(jsonb_build_object('title','New published hike','start_date',(current_date+8)::text,'place','National park','kind','hike','difficulty','moderate','distance','8.5 km','published',false,'registration_mode','approval','meeting_point','https://maps.app.goo.gl/newPin','time_label','7 am'))::text,true);
select public.publish_app_event(jsonb_build_object('title','New published hike','start_date',(current_date+8)::text,'place','National park','kind','hike','difficulty','moderate','distance','8.5 km','published',false,'registration_mode','approval','meeting_point','https://maps.app.goo.gl/newPin','time_label','7 am'),current_setting('test.created_hike')::uuid,(select updated_at from public.app_events(current_setting('test.created_hike')::uuid,true)));
select is((select title from public.app_events(current_setting('test.created_hike')::uuid,true)),'New published hike','officer can create and publish a new hike');
select is((select meeting_point from public.app_events(current_setting('test.created_hike')::uuid,true)),'https://maps.app.goo.gl/newPin','new hike saves the private meeting pin');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select is((select registration_mode from public.app_events(current_setting('test.created_hike')::uuid)),'approval','new published hike is visible to members');
select is((select meeting_point from public.app_events(current_setting('test.created_hike')::uuid)),'','new hike does not expose meetup before confirmation');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select lives_ok($$select public.set_event_registration('10000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000902','confirmed')$$,'officer may choose later applicant first');
select lives_ok($$select public.set_event_registration('10000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901','declined')$$,'officer may decline earliest applicant');
select throws_ok($$select public.set_event_registration('10000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901','anything')$$,'22023',null,'invalid decisions rejected');
select throws_ok($$select public.save_app_event('{}','10000000-0000-4000-8000-000000000901','2000-01-01')$$,'40001',null,'stale event edits rejected');
select set_config('test.event_version',(select updated_at::text from public.app_events('10000000-0000-4000-8000-000000000901',true)),true);
select lives_ok($$select public.save_app_event(jsonb_build_object('title','Updated open hike','start_date',(current_date+7)::text,'place','New park','kind','hike','published',true,'registration_mode','open','meeting_point','Updated pin','time_label','New time'),'10000000-0000-4000-8000-000000000901',current_setting('test.event_version')::timestamptz)$$,'officer atomically saves event and private meetup');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','later applicant is confirmed');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),true,'selected applicant gets meetup details');
select lives_ok($$select public.cancel_event_registration('10000000-0000-4000-8000-000000000902')$$,'selected participant can cancel');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),false,'cancellation removes access');
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000902')$$,'cancelled participant may request again');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'pending','reapplying requires fresh officer approval');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select lives_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000902')$$,'retry after decline is harmless');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'declined','applicant cannot erase officer decline');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000902')),'','declined applicant cannot see meetup');
select is((select time_label from public.app_events('10000000-0000-4000-8000-000000000901')),'New time','confirmed member sees updated meetup');
select lives_ok($$select public.cancel_event_registration('10000000-0000-4000-8000-000000000901')$$,'member can cancel open registration');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000901')),'','cancelled open registration is locked');
reset role;
update public.members set status='revoked' where id='00000000-0000-4000-8000-000000000901';
set local role authenticated;
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'revoked member cannot register again');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000904',true);
set local role authenticated;
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'outsider cannot register');
select is((select count(*)::int from public.app_events()),0,'unverified identity receives no personalized event data');
reset role;
select * from finish();
rollback;
