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

select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.chat_mute(current_setting('test.news')::uuid,true)$$,'22023',null,'admin cannot mute announcements');
select public.chat_send(current_setting('test.news')::uuid,md5('reaction-news')::uuid,'Reaction test');
select lives_ok($$select public.chat_react(md5('reaction-news')::uuid,'😭',true)$$,'crying reaction accepted');
select is(public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reactions'->0->>'emoji','😭','crying reaction is returned');
select public.chat_react(md5('reaction-news')::uuid,'😭',false);
select is(public.chat_history(current_setting('test.news')::uuid)->'messages'->0->'reactions','[]'::jsonb,'crying reaction can be removed');
select throws_ok($$select public.chat_react(md5('reaction-news')::uuid,'🥾',true)$$,'22023',null,'old picker reactions cannot be added');
reset role;
insert into club_private.chat_reactions values(md5('reaction-news')::uuid,md5('chat-user-1')::uuid,'🥾');
set local role authenticated;
select lives_ok($$select public.chat_react(md5('reaction-news')::uuid,'🥾',false)$$,'historical reactions can still be removed');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.chat_mute(current_setting('test.news')::uuid,true)$$,'22023',null,'member cannot mute announcements');
select lives_ok($$select public.chat_mute(current_setting('test.news')::uuid,false)$$,'legacy clients can clear announcement mute');
select lives_ok($$select public.chat_mute(current_setting('test.event')::uuid,true)$$,'event chat can still be muted');
select is(public.chat_history(current_setting('test.event')::uuid)->'channel'->>'muted','true','event mute saved');
select * from finish();
rollback;
