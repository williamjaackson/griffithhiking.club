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


insert into club_private.event_organisers(event_id,member_id) values
 ('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901');
insert into club_private.event_registrations(event_id,member_id,status) values
 ('10000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000901','confirmed');
insert into club_private.member_roles(member_id,role) values
 ('00000000-0000-4000-8000-000000000902','manager');
select set_config('test.delete_version',(select updated_at::text from public.events where id='10000000-0000-4000-8000-000000000901'),true);
set local role anon;
select throws_ok($$delete from public.events where id='10000000-0000-4000-8000-000000000901'$$,'42501',null,'anonymous cannot delete');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000901',true);
set local role authenticated;
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' returning id) select is((select count(*)::int from removed),0,'member cannot delete even as organiser');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000902',true);
set local role authenticated;
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' returning id) select is((select count(*)::int from removed),0,'manager cannot delete');
reset role;
update club_private.member_roles set role='priority' where member_id='00000000-0000-4000-8000-000000000902';
set local role authenticated;
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' returning id) select is((select count(*)::int from removed),0,'priority cannot delete');
reset role;
insert into club_private.officers(user_id) values ('00000000-0000-4000-8000-000000000904');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000904',true);
set local role authenticated;
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' returning id) select is((select count(*)::int from removed),0,'admin without verified student identity cannot delete');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000903',true);
set local role authenticated;
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' and updated_at='2000-01-01' returning id) select is((select count(*)::int from removed),0,'stale version cannot delete');
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' and updated_at=current_setting('test.delete_version')::timestamptz returning id) select is((select count(*)::int from removed),1,'admin deletes exact loaded version');
with removed as (delete from public.events where id='10000000-0000-4000-8000-000000000901' and updated_at=current_setting('test.delete_version')::timestamptz returning id) select is((select count(*)::int from removed),0,'repeat delete does not report a second success');
select is((select count(*)::int from public.app_events('10000000-0000-4000-8000-000000000901')),0,'deleted hike disappears from app');
reset role;
select is((select count(*)::int from club_private.event_meetups where event_id='10000000-0000-4000-8000-000000000901'),0,'meeting details removed');
select is((select count(*)::int from club_private.event_registrations where event_id='10000000-0000-4000-8000-000000000901'),0,'registrations removed');
select is((select count(*)::int from club_private.event_organisers where event_id='10000000-0000-4000-8000-000000000901'),0,'organiser association removed');
select is((select count(*)::int from public.events where id='10000000-0000-4000-8000-000000000902'),1,'other hikes untouched');
select is((select count(*)::int from public.members where id='00000000-0000-4000-8000-000000000901'),1,'member account untouched');
select * from finish();
rollback;
