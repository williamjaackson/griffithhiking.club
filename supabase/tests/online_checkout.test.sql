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

insert into club_private.trail_signing_keys(id,public_key,issuing) values('test',repeat('A',43),true);
insert into public.events(id,title,start_date,end_date,place,kind,published,registration_mode) values
 ('10000000-0000-4000-8000-000000000901','AGM',current_date,null,'Meeting room','meeting',true,'open'),
 ('10000000-0000-4000-8000-000000000902','Camping',current_date,current_date+2,'Campground','trip',true,'open');
insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,receipt)
values('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901','20000000-0000-4000-8000-000000000901',floor(extract(epoch from now()))-10,
 jsonb_build_object('id','20000000-0000-4000-8000-000000000901','at',floor(extract(epoch from now()))-10,'permit','original-permit','pass','original-pass'));
select set_config('test.return',jsonb_build_object('id','30000000-0000-4000-8000-000000000901','at',floor(extract(epoch from now())),
 'method','network','action','check-out','checkInId','20000000-0000-4000-8000-000000000901','checkedInAt',floor(extract(epoch from now()))-10,
 'kid','test','permit','original-permit','pass','original-pass','signature','issuer-signed-at-edge')::text,true);
set local role anon;
select throws_ok($$select public.prepare_my_checkout('10000000-0000-4000-8000-000000000901')$$,'42501',null,'anonymous cannot prepare checkout');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select throws_ok($$select public.prepare_my_checkout('10000000-0000-4000-8000-000000000901')$$,'22023',null,'another member cannot return someone else');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
select is(public.prepare_my_checkout('10000000-0000-4000-8000-000000000901')->'checkin'->>'id','20000000-0000-4000-8000-000000000901','own attendance is used for checkout');
select throws_ok($$select public.record_online_checkout(auth.uid(),'10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb)$$,'42501',null,'member cannot forge server receipt');
select is(jsonb_array_length(public.my_hike_history()),1,'meeting appears in event history');
select is((public.hike_leaderboard()->'self'->>'hikes')::int,1,'meeting counts as event attendance');
reset role;
set local role service_role;
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000902',current_setting('test.return')::jsonb)$$,'22023',null,'online checkout cannot fabricate attendance at another event');
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000902','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb)$$,'22023',null,'receipt is bound to member');
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb||'{"checkInId":"20000000-0000-4000-8000-000000000902"}')$$,'22023',null,'receipt is bound to checkin version');
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb||'{"pass":"other-pass"}')$$,'22023',null,'receipt uses canonical original credentials');
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb||jsonb_build_object('at',floor(extract(epoch from now()))+301))$$,'22023',null,'future returns rejected');
select is(public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb),current_setting('test.return')::jsonb,'online checkout saves without scanner role');
select is(public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb||'{"id":"30000000-0000-4000-8000-000000000902"}'),current_setting('test.return')::jsonb,'retry after a lost response returns the original confirmation');
reset role;
select is((select count(*)::int from club_private.hike_checkins),1,'checkout retains attendance');
set local role authenticated;
select is(jsonb_array_length(public.my_attendance_receipts()->'checkouts'),1,'return is available to member sync');
reset role;
update club_private.hike_checkins set receipt_id='20000000-0000-4000-8000-000000000902' where member_id='00000000-0000-4000-8000-000000000901';
set local role service_role;
select throws_ok($$select public.record_online_checkout('00000000-0000-4000-8000-000000000901','10000000-0000-4000-8000-000000000901',current_setting('test.return')::jsonb)$$,'22023',null,'late response cannot close a later visit');
reset role;
select * from finish();
rollback;
