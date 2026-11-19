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


-- Only real attendance unlocks member galleries, independent of registration.
insert into club_private.hike_checkins(event_id,member_id,receipt_id,scanned_at,receipt) values
(md5('chat-event-1')::uuid,md5('chat-user-3')::uuid,md5('gallery-attendance-3')::uuid,extract(epoch from now())::bigint,'{}'),
(md5('chat-event-1')::uuid,md5('chat-user-2')::uuid,md5('gallery-attendance-2')::uuid,extract(epoch from now())::bigint,'{}');

-- Put the multi-day event's final day yesterday in Brisbane.
update public.events set start_date=(now() at time zone 'Australia/Brisbane')::date-3,end_date=(now() at time zone 'Australia/Brisbane')::date-1 where id=md5('chat-event-1')::uuid;
delete from club_private.push_jobs;
select club_private.enqueue_gallery_reminders(((now() at time zone 'Australia/Brisbane')::date+time '09:59') at time zone 'Australia/Brisbane');
select is((select count(*)::int from club_private.push_jobs where kind='gallery_contribution_reminder'),0,'no contribution reminders before 10am on the next day');
select club_private.enqueue_gallery_reminders(((now() at time zone 'Australia/Brisbane')::date+time '10:00') at time zone 'Australia/Brisbane');
select is((select count(*)::int from club_private.push_jobs where kind='gallery_contribution_reminder'),2,'only actual attendees receive next-day reminders, not registered members or nonattending admins');
select club_private.enqueue_gallery_reminders(((now() at time zone 'Australia/Brisbane')::date+time '11:00') at time zone 'Australia/Brisbane');
select is((select count(*)::int from club_private.push_jobs where kind='gallery_contribution_reminder'),2,'repeat scheduler runs never duplicate a reminder');
select club_private.enqueue_gallery_reminders(((now() at time zone 'Australia/Brisbane')::date+time '22:00') at time zone 'Australia/Brisbane');
select is((select count(*)::int from club_private.push_jobs where kind='gallery_contribution_reminder'),2,'night scheduler does not add reminders');
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select throws_ok($$select club_private.enqueue_gallery_reminders()$$,'42501',null,'members cannot send reminders');
select throws_ok($$select * from club_private.gallery_activity$$,'42501',null,'contribution and view history is private');
reset role;
-- Publish two photos in one upload burst through the real publication trigger.
insert into club_private.gallery_photos(id,event_id,owner_id,original_path,preview_path,filename,mime_type,bytes,preview_bytes,width,height)
select md5('notice-photo-'||i)::uuid,md5('chat-event-1')::uuid,md5('chat-user-2')::uuid,'test/'||i||'/original.jpg','test/'||i||'/preview.jpg','photo.jpg','image/jpeg',10,5,10,10 from generate_series(1,2)i;
update club_private.gallery_photos set published_at=now(),publication_order=nextval('club_private.gallery_publication_seq') where id in (md5('notice-photo-1')::uuid,md5('notice-photo-2')::uuid);
select is((select count(*)::int from club_private.push_jobs where kind='gallery_photos'),2,'new photo jobs go to other attendees only');
select ok(not club_private.push_job_relevant(j),'contributor is removed from already-queued reminder') from club_private.push_jobs j where kind='gallery_contribution_reminder' and member_id=md5('chat-user-2')::uuid;
select ok(not club_private.push_job_relevant(j),'reminder replaces a simultaneous new-photo alert for the same album') from club_private.push_jobs j where photo_id=md5('notice-photo-1')::uuid;
-- No duplicate nag after a contributor deletes photos.
update club_private.gallery_photos set deleting_at=now() where id=md5('notice-photo-1')::uuid;
select ok(not club_private.push_job_relevant(j),'deleting a contribution does not re-enable reminder') from club_private.push_jobs j where kind='gallery_contribution_reminder' and member_id=md5('chat-user-2')::uuid;
update club_private.gallery_photos set deleting_at=null where id=md5('notice-photo-1')::uuid;
delete from club_private.push_jobs where kind='gallery_contribution_reminder';
-- Stop the automatic next-day scheduler in the rest of this fixture.
update public.events set end_date=(now() at time zone 'Australia/Brisbane')::date where id=md5('chat-event-1')::uuid;
insert into auth.sessions(id,user_id) values(md5('group-session')::uuid,md5('chat-user-3')::uuid);
insert into club_private.push_devices(id,member_id,session_id,token,platform) values(md5('group-device')::uuid,md5('chat-user-3')::uuid,md5('group-session')::uuid,'ExpoPushToken[group_test]','ios');
select is(jsonb_array_length(public.claim_push_deliveries()),0,'photo burst waits for batching window');
select is((select count(*)::int from club_private.push_jobs where kind='gallery_photos' and not expanded),2,'future jobs remain pending instead of being discarded by cron');
update club_private.push_jobs set due_at=now()-interval '1 second' where kind='gallery_photos';
select set_config('test.gallery_claim',public.claim_push_deliveries()::text,true);
select is(jsonb_array_length(current_setting('test.gallery_claim')::jsonb),1,'multiple photos produce one device alert');
select is(current_setting('test.gallery_claim')::jsonb->0->>'body','2 new photos in the album','batch has accurate photo count');
select is(current_setting('test.gallery_claim')::jsonb->0->'data'->>'eventId',md5('chat-event-1')::uuid::text,'gallery payload identifies the album');
select ok(length(current_setting('test.gallery_claim')::jsonb->0->>'collapseId')<=64,'collapse key fits APNs limit');
select is(jsonb_array_length(public.claim_push_deliveries()),0,'overlapping worker cannot re-lease gallery batch');
-- Retry after deleting the head photo still retains the other source.
update club_private.gallery_photos set deleting_at=now() where id=(select photo_id from club_private.push_jobs where kind='gallery_photos' and batched_into is null);
select is(club_private.push_batch_body(j),'1 new photo in the album','deleting one photo recomputes batch without losing other photos') from club_private.push_jobs j where kind='gallery_photos' and batched_into is null;
update club_private.push_deliveries set state='pending',lease=null,available_at=now();
select set_config('test.gallery_retry',public.claim_push_deliveries()::text,true);
select is(current_setting('test.gallery_retry')::jsonb->0->>'body','1 new photo in the album','retry rechecks current photo visibility');
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.gallery_seen(md5('chat-event-1')::uuid,9223372036854775807);
select public.gallery_seen(md5('chat-event-1')::uuid,0);
reset role;
select is((select seen_seq from club_private.gallery_activity where member_id=md5('chat-user-3')::uuid),(select max(publication_order) from club_private.gallery_photos),'seen position is capped to existing photos and never moves backward');
select ok(not club_private.push_job_relevant(j),'opening the album suppresses pending and retry photo alerts') from club_private.push_jobs j where kind='gallery_photos' and batched_into is null;
insert into club_private.gallery_photos(id,event_id,owner_id,original_path,preview_path,filename,mime_type,bytes,preview_bytes,width,height)
values(md5('notice-photo-3')::uuid,md5('chat-event-1')::uuid,md5('chat-user-2')::uuid,'test/3/original.jpg','test/3/preview.jpg','photo.jpg','image/jpeg',10,5,10,10);
update club_private.gallery_photos set published_at=now(),publication_order=nextval('club_private.gallery_publication_seq') where id=md5('notice-photo-3')::uuid;
select ok(due_at>=now()+interval '6 hours','subsequent album updates wait at least six hours') from club_private.push_jobs where photo_id=md5('notice-photo-3')::uuid;
update club_private.push_jobs set due_at=now()-interval '1 second' where photo_id=md5('notice-photo-3')::uuid;
select is(jsonb_array_length(public.claim_push_deliveries()),0,'a producer with a stale deadline cannot bypass album cooldown');
select ok(due_at>=now()+interval '6 hours','claim recomputes the deadline after a concurrently dispatched batch') from club_private.push_jobs where photo_id=md5('notice-photo-3')::uuid;

delete from club_private.hike_checkins where event_id=md5('chat-event-1')::uuid and member_id=md5('chat-user-3')::uuid;
select ok(not club_private.push_job_relevant(j),'attendance revocation suppresses photo alerts') from club_private.push_jobs j where photo_id=md5('notice-photo-3')::uuid;
set local role authenticated;
select throws_ok($$select public.gallery_seen(md5('chat-event-1')::uuid,0)$$,'42501',null,'revoked attendee cannot write album view state');
reset role;
-- Chats: retain source jobs while sending a single burst summary.
delete from club_private.push_jobs;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select public.chat_send(current_setting('test.event')::uuid,md5('group-chat-1')::uuid,'Hello');
select public.chat_send(current_setting('test.event')::uuid,md5('group-chat-2')::uuid,'@Person 3',null,null,'{}'::uuid[],array[md5('chat-user-3')::uuid],false);
reset role;
select is(jsonb_array_length(public.claim_push_deliveries()),0,'chat burst waits for short batching window');
update club_private.push_jobs set due_at=now()-interval '1 second' where kind='chat_message';
select set_config('test.chat_claim',public.claim_push_deliveries()::text,true);
select is(jsonb_array_length(current_setting('test.chat_claim')::jsonb),1,'chat burst produces one device alert');
select is(current_setting('test.chat_claim')::jsonb->0->>'body','2 new messages · You were mentioned','mention remains visible in combined summary');
select ok(current_setting('test.chat_claim')::jsonb->0->>'threadId' <> current_setting('test.gallery_claim')::jsonb->0->>'threadId','chat and album use separate groups even for same event');
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.chat_notifications(current_setting('test.event')::uuid,'mentions');
reset role;
select is(club_private.push_batch_body(j),'Mentioned you','changing to mentions-only filters sources even after grouping') from club_private.push_jobs j where kind='chat_message' and batched_into is null;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select public.chat_delete_message(md5('group-chat-2')::uuid);
reset role;
select ok(not club_private.push_job_relevant(j),'deleted mention plus mentions-only makes entire batch stale') from club_private.push_jobs j where kind='chat_message' and batched_into is null;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.chat_notifications(current_setting('test.event')::uuid,'all');
reset role;
select ok(club_private.push_job_relevant(j),'ordinary unread source survives when notifications are restored') from club_private.push_jobs j where kind='chat_message' and batched_into is null;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select public.chat_send(current_setting('test.event')::uuid,md5('group-chat-3')::uuid,'Another');
reset role;
select ok(due_at>=now()+interval '2 minutes','continued chat activity waits for cooldown') from club_private.push_jobs where message_id=md5('group-chat-3')::uuid;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.chat_mark_read(current_setting('test.event')::uuid,(select max(seq) from jsonb_to_recordset(public.chat_history(current_setting('test.event')::uuid)->'messages') as m(seq bigint)));
reset role;
select ok(not club_private.push_job_relevant(j),'read receipts suppress the grouped alert') from club_private.push_jobs j where kind='chat_message' and batched_into is null;
-- Event updates share a batch; urgent cancellation bypasses its timer.
delete from club_private.push_jobs;
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
select club_private.queue_push(md5('chat-event-1')::uuid,md5('chat-user-3')::uuid,'event_changed','confirmed','change-one','Event details changed','Open the event for details.');
select club_private.queue_push(md5('chat-event-1')::uuid,md5('chat-user-3')::uuid,'event_changed','confirmed','change-two','Event details changed','Open the event for details.');
select is(jsonb_array_length(public.claim_push_deliveries()),0,'repeated edits wait for a batching deadline');
update club_private.push_jobs set due_at=now()-interval '1 second' where kind='event_changed';
select set_config('test.edit_claim',public.claim_push_deliveries()::text,true);
select is(jsonb_array_length(current_setting('test.edit_claim')::jsonb),1,'repeated event edits produce one alert per recipient');
update public.events set cancelled_at=now() where id=md5('chat-event-1')::uuid;
select set_config('test.cancel_claim',public.claim_push_deliveries()::text,true);
select is(jsonb_array_length(current_setting('test.cancel_claim')::jsonb),1,'cancellation is delivered immediately despite change cooldown');
select is(current_setting('test.cancel_claim')::jsonb->0->'data'->>'kind','event_cancelled','cancellation keeps its own semantic notification');
select is(current_setting('test.edit_claim')::jsonb->0->>'threadId',current_setting('test.cancel_claim')::jsonb->0->>'threadId','related event alerts stack together');
select isnt(current_setting('test.edit_claim')::jsonb->0->>'collapseId',current_setting('test.cancel_claim')::jsonb->0->>'collapseId','cancellation cannot be overwritten by a delayed event update');
select * from finish();
rollback;
