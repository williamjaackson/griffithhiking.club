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
select is(jsonb_array_length(public.chat_members(current_setting('test.news')::uuid,search_query=>'  pErSoN 3  ')),1,'announcements admin searches names case-insensitively with whitespace trimmed');
select is(jsonb_array_length(public.chat_members(current_setting('test.news')::uuid,search_query=>'%')),0,'wildcards are literal text');
reset role;
insert into auth.users(id,email) select md5('search-member-'||i)::uuid,'search'||i||'@griffithuni.edu.au' from generate_series(1,60)i;
insert into public.members(id,name,status) select md5('search-member-'||i)::uuid,case when i>=59 then 'Zebra Match' else 'Search Person '||i end,'active' from generate_series(1,60)i;
set local role authenticated;
select set_config('test.member_page',public.chat_members(current_setting('test.news')::uuid)::text,true);
select is(jsonb_array_length(current_setting('test.member_page')::jsonb),50,'directory retains bounded infinite-scroll pages');
select set_config('test.matches',public.chat_members(current_setting('test.news')::uuid,search_query=>'zebra')::text,true);
select is(jsonb_array_length(current_setting('test.matches')::jsonb),2,'search finds members beyond the initial loaded page');
select is(jsonb_array_length(public.chat_members(current_setting('test.news')::uuid,after_name=>'Zebra Match',after_id=>(current_setting('test.matches')::jsonb->0->>'id')::uuid,search_query=>'zebra')),1,'matching name ties paginate using member ID');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.chat_members(current_setting('test.news')::uuid,search_query=>'Person')$$,'42501',null,'search cannot bypass announcements admin-only member list');
select is(jsonb_array_length(public.chat_members(current_setting('test.event')::uuid,search_query=>'Person')),2,'event search includes organiser and confirmed attendees');
select is(jsonb_array_length(public.chat_members(current_setting('test.event')::uuid,search_query=>'Person 4')),0,'pending applicants are not leaked by member search');
select is(jsonb_array_length(public.chat_members(current_setting('test.event')::uuid,search_query=>'Zebra')),0,'event search cannot list unrelated club members');
reset role;
set local role anon;
select throws_ok($$select public.chat_members(current_setting('test.news')::uuid,search_query=>'Person')$$,'42501',null,'anonymous caller cannot search members');
reset role;
select * from finish();
rollback;
