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


insert into club_private.trail_signing_keys(id,public_key,issuing) values('test',repeat('A',43),true);
update public.events set distance='8.5 km' where id='10000000-0000-4000-8000-000000000901';
insert into club_private.event_organisers(event_id,member_id) values('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901');
insert into club_private.member_roles(member_id,role) values('00000000-0000-4000-8000-000000000902','manager');
insert into club_private.event_registrations(event_id,member_id,status) values
 ('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901','confirmed'),
 ('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000902','pending');
set local role anon;
select is(jsonb_array_length(public.trail_pass_keys()),1,'public verification key available without private key');
select throws_ok('select * from club_private.trail_signing_keys','42501',null,'raw key table private');
select throws_ok('select public.prepare_my_trail_pass()','42501',null,'anonymous cannot issue a pass');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select set_config('test.pass',public.prepare_my_trail_pass()::text,true);
select is(public.prepare_my_trail_pass()->'claims'->>'jti',current_setting('test.pass')::jsonb->'claims'->>'jti','refreshes reuse the same credential');
select is(current_setting('test.pass')::jsonb->'claims'->>'sub',auth.uid()::text,'only own pass is issued');
select is(current_setting('test.pass')::jsonb->'claims'->>'av',public.app_account()->'member'->>'avatar_seed','signed QR claims contain the stored avatar hash');
select is(public.prepare_my_trail_pass()->'claims'->>'role','default','ordinary pass carries default accessory role');
select throws_ok($$select public.publish_trail_pass((current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'GHC1.test.fake')$$,'42501',null,'member cannot publish a signed credential');
select set_config('test.prep',public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('A',43))::text,true);
select is(jsonb_array_length(current_setting('test.prep')::jsonb->'members'),1,'organiser can prepare only confirmed active attendees');
select is(current_setting('test.prep')::jsonb->'permitClaims'->>'event','10000000-0000-4000-8000-000000000901','scanner authority scoped to the hike');
select is((current_setting('test.prep')::jsonb->'event'->>'distanceKm')::numeric,8.5::numeric,'distance frozen in preparation');
select is((current_setting('test.prep')::jsonb->'members'->0) ? 'phone',false,'roster omits contact information');
select throws_ok($$select public.prepare_hike_checkin('10000000-0000-4000-8000-000000000902',repeat('A',43))$$,'42501',null,'organiser cannot prepare someone else’s hike');
select throws_ok($$select public.record_verified_checkin(auth.uid(),null,null,null,0,'{}')$$,'42501',null,'clients cannot bypass signature verification');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select set_config('test.manager_pass',public.prepare_my_trail_pass()::text,true);
select is(current_setting('test.manager_pass')::jsonb->'claims'->>'role','manager','manager pass carries ranger hat role');
select lives_ok($$select public.prepare_hike_checkin('10000000-0000-4000-8000-000000000902',repeat('A',43))$$,'manager can prepare another hike');
select ok((public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('A',43))->'members'->0->>'avatarSeed') ~ '^[0-9a-f]{64}$','manager offline roster includes other members’ stored hashes');
reset role;
update club_private.member_roles set role='priority' where member_id='00000000-0000-4000-8000-000000000902';
set local role authenticated;
select is(public.prepare_my_trail_pass()->'claims'->>'role','priority','changed role appears in renewed pass');
select isnt(public.prepare_my_trail_pass()->'claims'->>'jti',current_setting('test.manager_pass')::jsonb->'claims'->>'jti','role changes issue a new canonical pass');
select throws_ok($$select public.prepare_hike_checkin('10000000-0000-4000-8000-000000000902',repeat('A',43))$$,'42501',null,'priority gives no scanning permission');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select lives_ok($$select public.prepare_hike_checkin('10000000-0000-4000-8000-000000000902',repeat('A',43))$$,'admin can prepare another hike');
select throws_ok($$select public.prepare_hike_checkin('10000000-0000-4000-8000-000000000903',repeat('A',43))$$,'22023',null,'draft is not a check-in event');
reset role;
set local role service_role;
select public.publish_trail_pass((current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'GHC1.test.signed');
select public.publish_checkin_permit((current_setting('test.prep')::jsonb->>'id')::uuid,'GHC-HOST1.test.signed');
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.forged","pass":"GHC1.test.signed"}')$$,'22023',null,'saved canonical permit independently checked');
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000902',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}')$$,'42501',null,'unrelated member cannot upload someone else’s receipt');
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint+86400,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}')$$,'22023',null,'future fabricated timestamps rejected');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}'),'accepted','member can sync their verified Bluetooth receipt');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000902',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}'),'duplicate','independent scanners reconcile to one attendance');
reset role;
select is((select count(*)::int from club_private.hike_checkins),1,'exactly one attendance after duplicate sync');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select is(jsonb_array_length(public.my_hike_history()),1,'attendance counts immediately without completing hike');
select is((public.my_hike_history()->0->>'distanceKm')::numeric,8.5::numeric,'walked distance uses prepared hike distance');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is(jsonb_array_length(public.my_hike_history()),0,'another member cannot see attendance');
reset role;
update club_private.trail_passes set revoked_at=now() where id=(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid;
set local role service_role;
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000903',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}')$$,'22023',null,'revoked pass rejected during reconciliation');
reset role;

-- Self check-in requires the scanner's own pass and retains all authority checks.
update club_private.trail_passes set revoked_at=null where id=(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid;
delete from club_private.hike_checkins where event_id='10000000-0000-4000-8000-000000000901';
delete from club_private.event_registrations where event_id='10000000-0000-4000-8000-000000000901' and member_id='00000000-0000-4000-8000-000000000901';
set local role service_role;
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000911',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}'),'accepted','assigned organiser can check themselves in without an RSVP');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000912',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}'),'duplicate','reopening check-in counts the organiser only once');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select set_config('test.pending_pass',public.prepare_my_trail_pass()::text,true);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select set_config('test.admin_pass',public.prepare_my_trail_pass()::text,true);
select is(public.prepare_my_trail_pass()->'claims'->>'role','admin','admin pass carries crown role');
select set_config('test.admin_prep',public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('B',43))::text,true);
reset role;
set local role service_role;
select public.publish_trail_pass((current_setting('test.pending_pass')::jsonb->'claims'->>'jti')::uuid,'GHC1.test.pending');
select public.publish_trail_pass((current_setting('test.admin_pass')::jsonb->'claims'->>'jti')::uuid,'GHC1.test.admin');
select public.publish_checkin_permit((current_setting('test.admin_prep')::jsonb->>'id')::uuid,'GHC-HOST1.test.admin');
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.admin_prep')::jsonb->>'id')::uuid,(current_setting('test.pending_pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000913',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.admin","pass":"GHC1.test.pending"}')$$,'22023',null,'self check-in exception does not admit another unconfirmed member');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000903',(current_setting('test.admin_prep')::jsonb->>'id')::uuid,(current_setting('test.admin_pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000914',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.admin","pass":"GHC1.test.admin"}'),'accepted','admin can check themselves in without an RSVP');
reset role;
update club_private.member_roles set role='manager' where member_id='00000000-0000-4000-8000-000000000902';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select set_config('test.manager_prep',public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('C',43))::text,true);
reset role;
set local role service_role;
select public.publish_checkin_permit((current_setting('test.manager_prep')::jsonb->>'id')::uuid,'GHC-HOST1.test.manager');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000902',(current_setting('test.manager_prep')::jsonb->>'id')::uuid,(current_setting('test.pending_pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000915',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.manager","pass":"GHC1.test.pending"}'),'accepted','manager can check themselves in despite an earlier pending RSVP');
reset role;


-- Return tracking is separate from attendance and is safe across upload order.
set local role anon;
select throws_ok('select public.my_attendance_receipts()','42501',null,'anonymous cannot read attendance receipts');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select throws_ok($$select public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed","action":"check-out"}')$$,'42501',null,'members cannot bypass checkout signature verification');
select throws_ok('select * from club_private.hike_checkouts','42501',null,'checkout table is private');
reset role;
set local role service_role;
select is(public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed","action":"check-out"}'),'accepted','organiser can check themselves out without an RSVP');
select is(public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed","action":"check-out"}'),'duplicate','checkout retries are idempotent');
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed","action":"check-out"}')$$,'22023',null,'checkout cannot enter attendance endpoint');
select throws_ok($$select public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}')$$,'22023',null,'checkin cannot enter checkout endpoint');
select throws_ok($$select public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint+86400,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed","action":"check-out"}')$$,'22023',null,'future checkouts are rejected');
reset role;
set local role authenticated;
select is(jsonb_array_length(public.my_hike_history()),1,'checkout preserves hiking history and distance');
select is((public.hike_leaderboard()->'self'->>'hikes')::int,1,'checkout preserves leaderboard credit');
select is(jsonb_array_length(public.my_attendance_receipts()->'checkouts'),1,'member receives own checkout receipt');
select is(jsonb_array_length(public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('A',43))->'checkouts'),1,'offline roster includes checkouts');
select is(jsonb_array_length(public.prepare_hike_checkin('10000000-0000-4000-8000-000000000901',repeat('A',43))->'members'),3,'scanner roster retains actual attendees without registrations');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select is(jsonb_array_length(public.my_attendance_receipts()->'checkouts'),0,'member attendance lookup does not leak other members checkouts');
select set_config('test.checkout_prep',public.prepare_hike_checkin('10000000-0000-4000-8000-000000000902',repeat('D',43))::text,true);
reset role;
insert into club_private.event_registrations(event_id,member_id,status) values('10000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000901','confirmed');
set local role service_role;
select public.publish_checkin_permit((current_setting('test.checkout_prep')::jsonb->>'id')::uuid,'GHC-HOST1.test.checkout');

select is(public.record_verified_checkout('00000000-0000-4000-8000-000000000902',(current_setting('test.checkout_prep')::jsonb->>'id')::uuid,(current_setting('test.pending_pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000903',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.checkout","pass":"GHC1.test.pending","action":"check-out"}'),'accepted','return can be recorded before another organiser uploads their unregistered self checkin');
select is(public.record_verified_checkout('00000000-0000-4000-8000-000000000901',(current_setting('test.checkout_prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'40000000-0000-4000-8000-000000000902',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.checkout","pass":"GHC1.test.signed","action":"check-out"}'),'accepted','independent scanner can upload checkout before the checkin');
reset role;
select is((select count(*)::int from club_private.hike_checkins where event_id='10000000-0000-4000-8000-000000000902'),0,'checkout never fabricates attendance');
set local role service_role;
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.checkout_prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'50000000-0000-4000-8000-000000000902',extract(epoch from now())::bigint-1,'{"permit":"GHC-HOST1.test.checkout","pass":"GHC1.test.signed"}'),'accepted','late uploaded original checkin is accepted');
reset role;
select ok((select o.scanned_at>=i.scanned_at from club_private.hike_checkins i join club_private.hike_checkouts o using(event_id,member_id) where i.event_id='10000000-0000-4000-8000-000000000902'),'return remains after delayed checkin reconciliation');
delete from club_private.hike_checkins where event_id='10000000-0000-4000-8000-000000000902';
delete from club_private.hike_checkouts where event_id='10000000-0000-4000-8000-000000000902';

-- Offline deletions are authorised, durable and safe against delayed uploads.
set local role anon;
select throws_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'42501',null,'anonymous cannot remove attendance');
reset role;
update club_private.member_roles set role='priority' where member_id='00000000-0000-4000-8000-000000000902';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select throws_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'42501',null,'priority cannot remove attendance');
select is(jsonb_array_length(public.checkin_removals()),0,'ordinary member cannot read others removals');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select throws_ok($$select * from club_private.checkin_removals$$,'42501',null,'raw deletion records remain private');
select throws_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint+301,'30000000-0000-4000-8000-000000000901')$$,'22023',null,'future deletion cutoffs rejected');
select lives_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'assigned organiser can remove attendance');
select is(jsonb_array_length(public.my_hike_history()),0,'deleted attendance immediately leaves history');
select is(jsonb_array_length(public.my_attendance_receipts()->'checkouts'),0,'deleting attendance clears matching checkout');
select is(public.hike_leaderboard()->'self','null'::jsonb,'deleted attendance leaves ranking');
select is(jsonb_array_length(public.checkin_removals()),1,'organiser receives durable deletion cutoff');
reset role;
set local role service_role;
select throws_ok($$select public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000921',extract(epoch from now())::bigint,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}')$$,'22023',null,'stale offline receipt cannot resurrect deleted attendance');
select is(public.record_verified_checkin('00000000-0000-4000-8000-000000000901',(current_setting('test.prep')::jsonb->>'id')::uuid,(current_setting('test.pass')::jsonb->'claims'->>'jti')::uuid,'20000000-0000-4000-8000-000000000921',extract(epoch from now())::bigint+1,'{"permit":"GHC-HOST1.test.signed","pass":"GHC1.test.signed"}'),'accepted','intentional newer check-in is accepted');
reset role;
set local role authenticated;
select lives_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'removal retries are idempotent');
select is(jsonb_array_length(public.my_hike_history()),1,'retrying old removal preserves later recheck');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is(jsonb_array_length(public.checkin_removals()),0,'unrelated priority member cannot read tombstones');
reset role;
update club_private.member_roles set role='manager' where member_id='00000000-0000-4000-8000-000000000902';
set local role authenticated;
select lives_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint+1,'30000000-0000-4000-8000-000000000901')$$,'manager can remove another member attendance');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select lives_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'admin can remove attendance');
reset role;
delete from club_private.event_organisers where event_id='10000000-0000-4000-8000-000000000901';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select is(jsonb_array_length(public.checkin_removals()),1,'member can still reconcile own deleted attendance without scanner access');
select throws_ok($$select public.remove_hike_checkin('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901',extract(epoch from now())::bigint,'30000000-0000-4000-8000-000000000901')$$,'42501',null,'former organiser cannot delete attendance');
reset role;
select * from finish();
rollback;
