begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
insert into auth.users(id,email)
 select md5('leaderboard-member-'||i)::uuid,'leader'||i||'@griffithuni.edu.au' from generate_series(1,15) i;
insert into auth.identities(provider_id,user_id,provider,identity_data)
 select id::text,id,'azure',jsonb_build_object('iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0','preferred_username',email,'full_name','Test Member','custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text))
 from auth.users where id in(select md5('leaderboard-member-'||i)::uuid from generate_series(1,15)i);
insert into public.members(id,name,phone) select md5('leaderboard-member-'||i)::uuid,'Walker '||lpad(i::text,2,'0'),null from generate_series(1,15)i;
insert into club_private.member_roles(member_id,role) values(md5('leaderboard-member-2')::uuid,'manager');
insert into club_private.officers(user_id) values(md5('leaderboard-member-1')::uuid);
update public.members set status='revoked' where id=md5('leaderboard-member-15')::uuid;
insert into public.events(id,title,start_date,place,kind,published,registration_mode)
 select md5('leaderboard-event-'||i)::uuid,'Walk '||i,current_date-30+i,'Park',case when i=1 then 'trip' when i=22 then 'social' else 'hike' end,i<>23,'open' from generate_series(1,23)i;
insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,distance_km,receipt)
 select md5('leaderboard-event-'||j)::uuid,md5('leaderboard-member-'||i)::uuid,md5('leaderboard-receipt-'||i||'-'||j)::uuid,extract(epoch from now())::bigint,case when i=2 then 999 else 1 end,'{}'
 from generate_series(1,15)i cross join generate_series(1,23)j
 where (i<=12 and j<=case when i<=9 then 21-i when i<=11 then 11 else 10 end)
 or (i=14 and j=22) or (i=15 and j<=21) or (i=1 and j=23);
set local role anon;
select throws_ok('select public.hike_leaderboard()','42501',null,'anonymous cannot read the leaderboard');
reset role;
select set_config('request.jwt.claim.sub',md5('leaderboard-member-12')::uuid::text,true);
set local role authenticated;
select set_config('test.board',public.hike_leaderboard()::text,true);
select is(jsonb_array_length(current_setting('test.board')::jsonb->'leaders'),10,'returns at most ten people even when rank ten is tied');
select is((current_setting('test.board')::jsonb->'self'->>'rank')::int,12,'own position is returned outside the top ten');
select is((current_setting('test.board')::jsonb->'self'->>'hikes')::int,10,'hikes and trips both count');
select is((current_setting('test.board')::jsonb->'leaders'->0->>'hikes')::int,20,'unpublished hikes do not count');
select is(current_setting('test.board')::jsonb->'leaders'->0->>'role','admin','rank includes crown presentation');
select is(current_setting('test.board')::jsonb->'leaders'->1->>'role','manager','rank includes ranger hat presentation');
select ok((current_setting('test.board')::jsonb->'leaders'->0->>'avatar_seed') ~ '^[a-f0-9]{64}$','regular member can see leaderboard avatar hashes');
select is((current_setting('test.board')::jsonb->'leaders'->9->>'rank')::int,10,'first tied tenth member has rank ten');
select is(current_setting('test.board')::jsonb->'leaders'->9->>'name','Walker 10','ties at the cutoff use stable alphabetical order');
select is((current_setting('test.board')::jsonb->'leaders'->9->>'tied')::boolean,true,'shared position is explicit');
select ok(not ((current_setting('test.board')::jsonb->'leaders'->0) ?| array['email','phone','emergency_contact','receipt']),'no contact or scan details exposed');
select throws_ok('select * from club_private.hike_checkins','42501',null,'leaderboard does not expose raw attendance');
reset role;
insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,distance_km,receipt) values(md5('leaderboard-event-20')::uuid,md5('leaderboard-member-2')::uuid,md5('leaderboard-receipt-2-20')::uuid,extract(epoch from now())::bigint,999,'{}');
set local role authenticated;
select set_config('test.board',public.hike_leaderboard()::text,true);
select is((current_setting('test.board')::jsonb->'leaders'->1->>'rank')::int,1,'equal hikes share first even with different distances');
select is((current_setting('test.board')::jsonb->'leaders'->2->>'rank')::int,3,'competition ranks skip a place after a tie');
reset role;
select set_config('request.jwt.claim.sub',md5('leaderboard-member-13')::uuid::text,true);
set local role authenticated;
select is(public.hike_leaderboard()->'self','null'::jsonb,'zero hikes has no fabricated rank');
reset role;
select set_config('request.jwt.claim.sub',md5('leaderboard-member-14')::uuid::text,true);
set local role authenticated;
select is((public.hike_leaderboard()->'self'->>'hikes')::int,1,'social attendance counts as an event');
reset role;
select set_config('request.jwt.claim.sub',md5('leaderboard-member-15')::uuid::text,true);
set local role authenticated;
select throws_ok('select public.hike_leaderboard()','42501',null,'inactive memberships cannot read rankings');
reset role;
update public.members set valid_until=current_date-1 where id=md5('leaderboard-member-1')::uuid;
select set_config('request.jwt.claim.sub',md5('leaderboard-member-12')::uuid::text,true);
set local role authenticated;
select is(public.hike_leaderboard()->'leaders'->0->>'id',md5('leaderboard-member-2')::uuid::text,'expired members leave the current member rankings');
select * from finish();
rollback;
