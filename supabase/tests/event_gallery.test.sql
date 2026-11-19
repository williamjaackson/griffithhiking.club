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
select set_config('request.jwt.claim.sub',md5('chat-user-4')::uuid::text,true);
set local role authenticated;
select is(jsonb_array_length(public.gallery_albums()),0,'registration without attendance does not reveal albums');
select throws_ok($$select public.gallery_album(md5('chat-event-1')::uuid)$$,'42501',null,'registered non-attendee cannot open album');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select is(jsonb_array_length(public.gallery_albums()),1,'attendee sees only attended published events');
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->>'count','0','attended event starts with empty album');
select throws_ok($$select public.gallery_prepare(md5('too-large')::uuid,md5('chat-event-1')::uuid,'original.jpg','image/jpeg',52428801,100,8000,6000)$$,'22023',null,'oversized original is rejected rather than silently compressed');
select throws_ok($$select public.gallery_prepare(md5('bad-mime')::uuid,md5('chat-event-1')::uuid,'script.svg','image/svg+xml',100,100,8000,6000)$$,'22023',null,'active content is not accepted as a photo');
select set_config('test.first',public.gallery_prepare(md5('gallery-photo-a')::uuid,md5('chat-event-1')::uuid,'original.HEIC','image/heic',12000000,1000,8000,6000)::text,true);
select is(current_setting('test.first')::jsonb->>'bytes','12000000','12 MB original is retained at native size');
select is(current_setting('test.first')::jsonb->>'width','8000','full resolution is retained');
select is(current_setting('test.first')::jsonb->>'mimeType','image/heic','original HEIC format retained');
select is(jsonb_array_length(public.gallery_album(md5('chat-event-1')::uuid)->'photos'),0,'unpublished uploads do not appear in gallery');
select throws_ok($$select public.gallery_publish(md5('gallery-photo-a')::uuid)$$,'40001',null,'cannot publish until both original and preview exist');
select throws_ok($$select public.gallery_prepare(md5('gallery-photo-a')::uuid,md5('chat-event-1')::uuid,'changed.jpg','image/jpeg',12,10,2,2)$$,'22023',null,'retry cannot change original metadata');
-- Upload object creation exercises real storage RLS policies.
insert into storage.objects(bucket_id,name,metadata) values('event-gallery',current_setting('test.first')::jsonb->>'path','{"size":12000000,"mimetype":"image/heic"}');
select throws_ok($$select public.gallery_publish(md5('gallery-photo-a')::uuid)$$,'40001',null,'original alone is not published');
insert into storage.objects(bucket_id,name,metadata) values('event-gallery',current_setting('test.first')::jsonb->>'previewPath','{"size":1000,"mimetype":"image/jpeg"}');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id='event-gallery'),0,'other attendee cannot read another member staging files');
select throws_ok($$select public.gallery_publish(md5('gallery-photo-a')::uuid)$$,'42501',null,'cannot publish another member upload');
select throws_ok($$insert into storage.objects(bucket_id,name) values('event-gallery','unprepared/path.jpg')$$,'42501',null,'arbitrary upload paths denied');
select set_config('test.second',public.gallery_prepare(md5('gallery-photo-b')::uuid,md5('chat-event-1')::uuid,'second.png','image/png',3000,500,1500,1200,'2026-11-15T09:30:00+10:00')::text,true);
insert into storage.objects(bucket_id,name,metadata) values
('event-gallery',current_setting('test.second')::jsonb->>'path','{"size":3000,"mimetype":"image/png"}'),
('event-gallery',current_setting('test.second')::jsonb->>'previewPath','{"size":500,"mimetype":"image/jpeg"}');
select public.gallery_publish(md5('gallery-photo-b')::uuid);
select ok(not exists(select 1 from jsonb_array_elements(public.gallery_album(md5('chat-event-1')::uuid)->'photos') p where p->>'id'=md5('gallery-photo-b')::uuid::text),'submitted upload is hidden until reviewed');
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
select public.moderation_decide((public.moderation_queue()->'items'->0->>'id')::uuid,'approve');
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
select is((current_setting('test.second')::jsonb->>'takenAt')::timestamptz,'2026-11-14T23:30:00Z'::timestamptz,'capture timestamp and timezone survive upload preparation');
select throws_ok($$select public.gallery_prepare(md5('gallery-photo-b')::uuid,md5('chat-event-1')::uuid,'second.png','image/png',3000,500,1500,1200,'2026-11-16T00:00:00Z')$$,'22023',null,'capture metadata cannot change on upload retry');
select is((public.gallery_album(md5('chat-event-1')::uuid)->'photos'->0->>'takenAt')::timestamptz,'2026-11-14T23:30:00Z'::timestamptz,'album includes capture timestamp');

select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->'cover'->>'id',md5('gallery-photo-b')::uuid::text,'first completed upload from any member is the default cover');
select throws_ok($$select public.gallery_set_cover(md5('chat-event-1')::uuid,md5('gallery-photo-b')::uuid)$$,'42501',null,'attending manager cannot set album cover');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select public.gallery_publish(md5('gallery-photo-a')::uuid);
select public.gallery_publish(md5('gallery-photo-a')::uuid);
select ok(not exists(select 1 from jsonb_array_elements(public.gallery_album(md5('chat-event-1')::uuid)->'photos') p where p->>'id'=md5('gallery-photo-a')::uuid::text),'submitted upload is hidden until reviewed');
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
select public.moderation_decide((public.moderation_queue()->'items'->0->>'id')::uuid,'approve');
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->>'count','2','lost publish acknowledgement retry cannot duplicate a photo');
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->'cover'->>'id',md5('gallery-photo-b')::uuid::text,'later upload does not change default cover');
select is((select count(*)::int from storage.objects where bucket_id='event-gallery'),4,'attendee can access published originals and previews');
select throws_ok($$select public.gallery_delete(md5('gallery-photo-b')::uuid)$$,'42501',null,'member cannot delete another uploader photo');
with changed as(update storage.objects set metadata='{}' where bucket_id='event-gallery' returning *) select is((select count(*)::int from changed),0,'original objects cannot be overwritten');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
set local role authenticated;
select lives_ok($$select public.gallery_album(md5('chat-event-1')::uuid)$$,'admin can moderate without attending');
select public.gallery_set_cover(md5('chat-event-1')::uuid,md5('gallery-photo-a')::uuid);
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->'cover'->>'id',md5('gallery-photo-a')::uuid::text,'admin chosen cover overrides default');
select public.gallery_set_cover(md5('chat-event-1')::uuid,null);
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->'cover'->>'id',md5('gallery-photo-b')::uuid::text,'admin can reset to first-upload cover');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-4')::uuid::text,true);
set local role authenticated;
select throws_ok($$select public.report_content('gallery',md5('gallery-photo-a')::uuid,'Privacy or safety')$$,'42501',null,'gallery reports require actual album access');
select set_config('request.jwt.claim.sub',md5('chat-user-2')::uuid::text,true);
select public.report_content('gallery',md5('gallery-photo-a')::uuid,'Privacy or safety');
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
select is(public.moderation_queue()->'items'->0->>'reason','Privacy or safety','album report reaches the admin queue');
select is(jsonb_array_length(public.moderation_queue()->'items'->0->'media'),1,'reported album photo includes both review paths');
reset role;
-- Revocation applies to metadata AND storage read policies, not merely the UI.
delete from club_private.hike_checkins where event_id=md5('chat-event-1')::uuid and member_id=md5('chat-user-3')::uuid;
select set_config('request.jwt.claim.sub',md5('chat-user-3')::uuid::text,true);
set local role authenticated;
select is(jsonb_array_length(public.gallery_albums()),0,'removed attendance revokes album list');
select is((select count(*)::int from storage.objects where bucket_id='event-gallery'),0,'removed attendance revokes original storage access even for uploader');
select throws_ok($$select public.gallery_album(md5('chat-event-1')::uuid)$$,'42501',null,'removed attendance revokes direct album RPC');
reset role;
select set_config('request.jwt.claim.sub',md5('chat-user-1')::uuid::text,true);
set local role authenticated;
select public.gallery_set_cover(md5('chat-event-1')::uuid,md5('gallery-photo-a')::uuid);
select public.moderation_decide((public.moderation_queue()->'items'->0->>'id')::uuid,'remove');
select public.gallery_delete(md5('gallery-photo-a')::uuid);
select is(public.gallery_album(md5('chat-event-1')::uuid)->'album'->'cover'->>'id',md5('gallery-photo-b')::uuid::text,'deleted cover falls back to earliest remaining published photo');
select is((select count(*)::int from storage.objects where bucket_id='event-gallery'),2,'deleted photo immediately hidden from storage signing');
select throws_ok($$select public.claim_unused_gallery_photos()$$,'42501',null,'app accounts cannot claim cleanup jobs');
reset role;
set local role service_role;
select is(jsonb_array_length(public.claim_unused_gallery_photos()),1,'worker claims deleted originals and previews for API cleanup');
select public.finish_gallery_cleanup(array[md5('gallery-photo-a')::uuid]);
reset role;
select is((select count(*)::int from club_private.gallery_photos where id=md5('gallery-photo-a')::uuid),0,'worker finalises metadata cleanup');
set local role anon;
select throws_ok($$select public.gallery_albums()$$,'42501',null,'unauthenticated caller cannot list galleries');
select is((select count(*)::int from storage.objects where bucket_id='event-gallery'),0,'private storage inaccessible to anonymous requests');
reset role;
select * from finish();
rollback;
