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
insert into auth.users(id,email) values ('00000000-0000-4000-8000-000000000905','manager@griffithuni.edu.au');
insert into auth.identities(provider_id,user_id,provider,identity_data)
 select id::text,id,'azure',jsonb_build_object('iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0','preferred_username',email,'full_name','Manager',
 'custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text))
 from auth.users where id='00000000-0000-4000-8000-000000000905';
insert into public.members(id,name,phone) values('00000000-0000-4000-8000-000000000905','Manager',null);
set local role anon;
select throws_ok($$select public.set_member_role('00000000-0000-4000-8000-000000000901','priority')$$,'42501',null,'anonymous cannot assign roles');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;

select is(public.app_account()->>'role','admin','existing officer maps to admin');
select lives_ok($$select public.set_member_role('00000000-0000-4000-8000-000000000902','priority')$$,'admin can assign priority');
select lives_ok($$select public.set_member_role('00000000-0000-4000-8000-000000000905','manager')$$,'admin can assign manager');
select throws_ok($$select public.set_member_role('00000000-0000-4000-8000-000000000901','admin')$$,'22023',null,'endpoint cannot manufacture admins');
select throws_ok($$select public.set_member_role('00000000-0000-4000-8000-000000000903','default')$$,'22023',null,'endpoint cannot downgrade admin');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;

select is(public.app_account()->>'role','default','ordinary member has no priority');
select throws_ok($$select public.set_member_role(auth.uid(),'priority')$$,'42501',null,'member cannot promote themselves');
select throws_ok($$insert into club_private.member_roles(member_id,role) values(auth.uid(),'priority')$$,'42501',null,'role table is inaccessible');
select throws_ok('select club_private.member_role()','42501',null,'private role helper is not callable');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'pending','ordinary selection request still awaits approval');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select is(public.app_account()->>'role','priority','priority role comes from server');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000902')),'','priority does not reveal pin before registration');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role skips selection approval');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),true,'confirmed role unlocks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select public.cancel_event_registration('10000000-0000-4000-8000-000000000902');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),false,'cancellation locks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role also skips approval when rejoining');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000903')$$,'22023',null,'role cannot register for draft');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000904')$$,'22023',null,'role cannot register for past hike');
select throws_ok($$select public.set_member_role(auth.uid(),'manager')$$,'42501',null,'lower role cannot assign roles');
select throws_ok($$select public.save_app_event('{"published":true}')$$,'42501',null,'priority does not grant publishing permission');
reset role;
update public.members set valid_until=current_date-2 where id='00000000-0000-4000-8000-000000000902';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'role cannot bypass expired membership');
reset role;
update public.members set valid_until=null where id='00000000-0000-4000-8000-000000000902';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000905',true);
set local role authenticated;
select is(public.app_account()->>'role','manager','manager role comes from server');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000902')),'','priority does not reveal pin before registration');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role skips selection approval');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),true,'confirmed role unlocks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select public.cancel_event_registration('10000000-0000-4000-8000-000000000902');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),false,'cancellation locks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role also skips approval when rejoining');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000903')$$,'22023',null,'role cannot register for draft');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000904')$$,'22023',null,'role cannot register for past hike');
select throws_ok($$select public.set_member_role(auth.uid(),'manager')$$,'42501',null,'lower role cannot assign roles');
select throws_ok($$select public.save_app_event('{"published":true}')$$,'42501',null,'priority does not grant publishing permission');
reset role;
update public.members set valid_until=current_date-2 where id='00000000-0000-4000-8000-000000000905';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000905',true);
set local role authenticated;
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'role cannot bypass expired membership');
reset role;
update public.members set valid_until=null where id='00000000-0000-4000-8000-000000000905';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select is(public.app_account()->>'role','admin','admin role comes from server');
select is((select meeting_point from public.app_events('10000000-0000-4000-8000-000000000902')),'','priority does not reveal pin before registration');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role skips selection approval');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),true,'confirmed role unlocks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select public.cancel_event_registration('10000000-0000-4000-8000-000000000902');
select is((select details_unlocked from public.app_events('10000000-0000-4000-8000-000000000902')),false,'cancellation locks meetup');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','role also skips approval when rejoining');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000903')$$,'22023',null,'role cannot register for draft');
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000904')$$,'22023',null,'role cannot register for past hike');
reset role;
update public.members set valid_until=current_date-2 where id='00000000-0000-4000-8000-000000000903';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'role cannot bypass expired membership');
reset role;
update public.members set valid_until=null where id='00000000-0000-4000-8000-000000000903';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;

select public.set_member_role('00000000-0000-4000-8000-000000000901','priority');
select public.set_event_registration('10000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000902','declined');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;

select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'confirmed','new priority member can confirm an existing pending request');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;

select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'declined','priority cannot override explicit admin decline');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;

select public.set_member_role('00000000-0000-4000-8000-000000000905','default');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000905',true);
set local role authenticated;

select is(public.app_account()->>'role','default','role removal is reflected in account');
select public.cancel_event_registration('10000000-0000-4000-8000-000000000902');
select public.register_for_event('10000000-0000-4000-8000-000000000902');
select is((select registration_status from public.app_events('10000000-0000-4000-8000-000000000902')),'pending','removed role requires approval on re-registration');
reset role;
update public.members set status='revoked' where id='00000000-0000-4000-8000-000000000901';
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;

select throws_ok($$select public.register_for_event('10000000-0000-4000-8000-000000000901')$$,'42501',null,'priority cannot bypass revoked membership');
reset role;
select * from finish();
rollback;
