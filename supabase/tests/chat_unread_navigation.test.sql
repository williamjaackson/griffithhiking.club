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

-- 150 real rows: first unread falls well outside the most recent 50.
insert into club_private.chat_messages(id,channel_id,author_id,body)
select md5('unread-'||i)::uuid,current_setting('test.event')::uuid,md5('chat-user-2')::uuid,'Message '||i from generate_series(1,150)i;
select set_config('test.read20',(select seq::text from club_private.chat_messages where id=md5('unread-20')::uuid),true);
select set_config('test.read150',(select seq::text from club_private.chat_messages where id=md5('unread-150')::uuid),true);
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.chat_mark_read(current_setting('test.event')::uuid,current_setting('test.read20')::bigint);
select set_config('test.open',public.chat_unread_window(current_setting('test.event')::uuid)::text,true);
select is(current_setting('test.open')::jsonb->>'unreadMessage',md5('unread-21')::uuid::text,'opens first unread outside latest page');
select ok(exists(select 1 from jsonb_array_elements(current_setting('test.open')::jsonb->'messages')m where m->>'id'=md5('unread-21')::uuid::text),'first unread included in opening window');
select is(current_setting('test.open')::jsonb->>'hasNewer','true','unread opening exposes remaining pages');
select is(current_setting('test.open')::jsonb->>'lastRead',current_setting('test.read20'),'opening does not mark anything read');
select is((current_setting('test.open')::jsonb->'channel'->>'unread')::int,130,'badge still counts all 130 unread messages');
select ok(jsonb_array_length(current_setting('test.open')::jsonb->'messages')<=50,'opening remains bounded for large unread backlog');
-- A second device reading further must never be undone by a stale first device.
select public.chat_mark_read(current_setting('test.event')::uuid,current_setting('test.read150')::bigint);
select public.chat_mark_read(current_setting('test.event')::uuid,current_setting('test.read20')::bigint);
select is(public.chat_unread_window(current_setting('test.event')::uuid)->>'lastRead',current_setting('test.read150'),'stale device acknowledgement cannot move watermark backward');
select is(public.chat_unread_window(current_setting('test.event')::uuid)->>'unreadMessage',null,'fully read chat opens without unread divider');
select is(public.chat_unread_window(current_setting('test.event')::uuid)->'messages'->0->>'body','Message 150','fully read chat opens at latest');
select is(public.chat_unread_window(current_setting('test.event')::uuid)->>'hasOlder','true','fully read chat can still paginate older history');
select is(public.chat_unread_window(current_setting('test.news')::uuid)->>'unreadMessage',null,'empty chat has no phantom unread position');
select is(public.chat_unread_window(current_setting('test.news')::uuid)->>'hasOlder','false','empty chat has no phantom older page');
reset role;
-- Skip own messages, system events and deleted content when choosing the boundary.
insert into club_private.chat_messages(id,channel_id,author_id,body) values(md5('unread-own')::uuid,current_setting('test.event')::uuid,md5('chat-user-3')::uuid,'Own');
insert into club_private.chat_messages(id,channel_id,body,system) values(md5('unread-system')::uuid,current_setting('test.event')::uuid,'Person joined',true);
insert into club_private.chat_messages(id,channel_id,author_id,body,deleted_at) values(md5('unread-deleted')::uuid,current_setting('test.event')::uuid,md5('chat-user-2')::uuid,'',now());
set local role authenticated;
select is(public.chat_unread_window(current_setting('test.event')::uuid)->>'unreadMessage',null,'own, system and deleted messages do not create divider');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
-- Simulate a committed send whose acknowledgement was lost: retry UUID through real RPC.
select public.chat_send(current_setting('test.event')::uuid,md5('retry-reply')::uuid,'Reply',md5('unread-21')::uuid);
select public.chat_send(current_setting('test.event')::uuid,md5('retry-reply')::uuid,'Reply',md5('unread-21')::uuid);
select is(public.chat_history(current_setting('test.event')::uuid)->'messages'->0->'reply'->>'id',md5('unread-21')::uuid::text,'reply preserves navigation target beyond recent page');
reset role;
select is((select count(*)::int from club_private.chat_messages where id=md5('retry-reply')::uuid),1,'lost acknowledgement retry creates exactly one server message');
select is((select count(*)::int from club_private.push_jobs where message_id=md5('retry-reply')::uuid and member_id=md5('chat-user-3')::uuid),1,'lost acknowledgement retry creates exactly one recipient notification');
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select is(public.chat_unread_window(current_setting('test.event')::uuid)->>'unreadMessage',md5('retry-reply')::uuid::text,'reconnected reader finds first new human message');
select lives_ok($$select public.chat_message_window(current_setting('test.event')::uuid,md5('unread-21')::uuid)$$,'reply target resolves across pagination');
reset role;
update club_private.chat_messages set body='',deleted_at=now() where id=md5('unread-21')::uuid;
set local role authenticated;
select is((select m->>'deleted' from jsonb_array_elements(public.chat_message_window(current_setting('test.event')::uuid,md5('unread-21')::uuid)->'messages')m where m->>'id'=md5('unread-21')::uuid::text),'true','deleted reply target resolves to tombstone');
reset role;
update club_private.event_registrations set status='cancelled' where event_id=md5('chat-event-1')::uuid and member_id=md5('chat-user-3')::uuid;
set local role authenticated;
select throws_ok($$select public.chat_unread_window(current_setting('test.event')::uuid)$$,'42501',null,'revoked registration cannot use unread navigation to regain access');
select throws_ok($$select public.chat_message_window(current_setting('test.event')::uuid,md5('unread-21')::uuid)$$,'42501',null,'revoked registration cannot follow a reply');
reset role;
set local role anon;
select throws_ok($$select public.chat_unread_window(current_setting('test.event')::uuid)$$,'42501',null,'unauthenticated caller cannot read opening context');
reset role;
select * from finish();
rollback;
