begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select no_plan();
insert into auth.users(id,email) select md5('chat-user-'||i)::uuid,'chat'||i||'@griffithuni.edu.au' from generate_series(1,7)i;
insert into auth.identities(provider_id,user_id,provider,identity_data)
 select id::text,id,'azure',jsonb_build_object('iss','https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0','preferred_username',email,'custom_claims',jsonb_build_object('tid','5a7cc8ab-a4dc-4f9b-bf60-66714049ad62','oid',id::text)) from auth.users where id in(select md5('chat-user-'||i)::uuid from generate_series(1,6)i);
insert into public.members(id,name,status) select md5('chat-user-'||i)::uuid,'Person '||i,'active' from generate_series(1,7)i;
insert into club_private.officers(user_id) values(md5('chat-user-1')::uuid);
insert into club_private.member_roles(member_id,role) values(md5('chat-user-2')::uuid,'manager');
insert into public.events(id,title,start_date,place,kind,published,registration_mode) select md5('chat-event-'||i)::uuid,'Chat event '||i,current_date+2,'Park','hike',i<>2,'approval' from generate_series(1,2)i;
insert into club_private.event_organisers(event_id,member_id) values(md5('chat-event-1')::uuid,md5('chat-user-2')::uuid);
insert into club_private.event_registrations(event_id,member_id,status) values
(md5('chat-event-1')::uuid,md5('chat-user-3')::uuid,'confirmed'),
(md5('chat-event-1')::uuid,md5('chat-user-4')::uuid,'pending');
select set_config('test.event',(select id::text from club_private.chat_channels where event_id=md5('chat-event-1')::uuid),true);
select set_config('test.news',(select id::text from club_private.chat_channels where kind='announcements'),true);

-- More than a page of readers: the preview is bounded, the count is not.
insert into auth.users(id,email) select md5('receipt-user-'||i)::uuid,'receipt'||i||'@griffithuni.edu.au' from generate_series(1,60)i;
insert into public.members(id,name,status) select md5('receipt-user-'||i)::uuid,'Reader '||lpad(i::text,2,'0'),'active' from generate_series(1,60)i;
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
set local role authenticated;
select public.chat_send(current_setting('test.news')::uuid,md5('receipt-news')::uuid,'Announcement');
select lives_ok($$select public.chat_members(current_setting('test.news')::uuid)$$,'admin can list announcement members');
select is(jsonb_array_length(public.chat_members(current_setting('test.news')::uuid)),50,'announcement members paginate');
select is(jsonb_array_length(public.chat_members(current_setting('test.news')::uuid,'Reader 43',md5('receipt-user-43')::uuid)),17,'remaining announcement members are reachable');
reset role;
insert into club_private.chat_reads(channel_id,member_id,last_seq)
 select current_setting('test.news')::uuid,md5('receipt-user-'||i)::uuid,(select seq from club_private.chat_messages where id=md5('receipt-news')::uuid) from generate_series(1,60)i;
set local role authenticated;
select is((public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads'->>'count')::int,60,'receipt count includes every reader beyond first page');
select is(jsonb_array_length(public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads'->'people'),3,'receipt preview includes only three avatars');
select is(public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads'->'people'->0->>'name','Reader 01','reader preview has stable ordering');
select ok((public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads'->'people'->0) ? 'avatarSeed','receipt preview includes avatar seed');
select ok(not ((public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads'->'people'->0) ? 'phone'),'receipt preview excludes private contacts');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.chat_members(current_setting('test.news')::uuid)$$,'42501',null,'manager cannot list announcement members');
select is(public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reads','null'::jsonb,'manager cannot see announcement receipt preview');
select is(public.chat_search(current_setting('test.news')::uuid,'Announcement')->0->'reads','null'::jsonb,'search does not leak announcement receipts');
select throws_ok($$select public.chat_message_readers(md5('receipt-news')::uuid)$$,'42501',null,'manager cannot fetch announcement reader details');
select public.chat_send(current_setting('test.event')::uuid,md5('receipt-event')::uuid,'Event message');
select public.chat_mark_read(current_setting('test.event')::uuid,(public.chat_history(current_setting('test.event')::uuid)->'messages'->0->>'seq')::bigint);
select is((public.chat_history(current_setting('test.event')::uuid)->'messages'->0->'reads'->>'count')::int,0,'sender is excluded from own receipt count');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.chat_mark_read(current_setting('test.event')::uuid,(public.chat_history(current_setting('test.event')::uuid)->'messages'->0->>'seq')::bigint);
select is((public.chat_history(current_setting('test.event')::uuid)->'messages'->0->'reads'->>'count')::int,1,'ordinary event participants can see read receipts');
select throws_ok($$select public.chat_members(current_setting('test.news')::uuid)$$,'42501',null,'ordinary member cannot list announcement members');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select public.chat_delete_message(md5('receipt-event')::uuid);
select is(public.chat_history(current_setting('test.event')::uuid)->'messages'->0->'reads','null'::jsonb,'deleted messages no longer display receipt previews');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-4')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.chat_history(current_setting('test.event')::uuid)$$,'42501',null,'pending event applicants cannot access receipts or messages');
select * from finish();
rollback;
