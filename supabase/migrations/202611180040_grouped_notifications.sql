begin;
-- Keep source jobs for deduplication and rechecking access, even when delivered as one batch.
alter table club_private.push_jobs add column due_at timestamptz not null default now();
alter table club_private.push_jobs add column dispatched_at timestamptz;
alter table club_private.push_jobs add column batched_into uuid references club_private.push_jobs(id) on delete cascade;
alter table club_private.push_jobs add column photo_id uuid references club_private.gallery_photos(id) on delete set null;
create index push_batch_sources on club_private.push_jobs(batched_into) where batched_into is not null;
create index push_dispatch_scope on club_private.push_jobs(member_id,kind,channel_id,event_id,dispatched_at desc) where dispatched_at is not null;
create index push_jobs_due on club_private.push_jobs(due_at) where not expanded;
alter table club_private.push_jobs drop constraint push_jobs_kind_check;
alter table club_private.push_jobs add constraint push_jobs_kind_check check(kind in ('event_published','registration_approved','application_declined','registration_removed','event_changed','event_cancelled','event_reminder','draft_created','chat_message','gallery_photos','gallery_contribution_reminder'));
alter table club_private.push_jobs drop constraint push_jobs_audience_check;
alter table club_private.push_jobs add constraint push_jobs_audience_check check(audience in ('member','confirmed','pending','declined','admin','chat','attendee'));

-- Contribution history survives deletion of a photo, so we never nag somebody who already contributed.
create table club_private.gallery_activity (
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 contributed_at timestamptz,
 seen_seq bigint not null default 0,
 primary key(event_id,member_id)
);
alter table club_private.gallery_activity enable row level security;
revoke all on club_private.gallery_activity from public,anon,authenticated;
insert into club_private.gallery_activity(event_id,member_id,contributed_at)
select event_id,owner_id,min(published_at) from club_private.gallery_photos
where published_at is not null and event_id is not null and owner_id is not null group by event_id,owner_id;
create function public.gallery_seen(event uuid,through_seq bigint) returns void
language plpgsql security definer set search_path='' as $$
declare top_seq bigint;
begin
 if not club_private.gallery_access(event) then raise exception 'Album unavailable.' using errcode='42501'; end if;
 if through_seq is null or through_seq<0 then raise exception 'Invalid photo position.' using errcode='22023'; end if;
 select coalesce(max(publication_order),0) into top_seq from club_private.gallery_photos where event_id=event and published_at is not null;
 insert into club_private.gallery_activity(event_id,member_id,seen_seq) values(event,auth.uid(),least(through_seq,top_seq))
 on conflict(event_id,member_id) do update set seen_seq=greatest(gallery_activity.seen_seq,excluded.seen_seq);
end;
$$;
create function club_private.gallery_notification_recipient(event uuid,recipient uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.push_member_active(recipient) and exists(select 1 from public.events e
 join club_private.hike_checkins c on c.event_id=e.id and c.member_id=recipient
 where e.id=event and e.published and e.cancelled_at is null);
$$;
create function club_private.gallery_delivery_time(at_time timestamptz) returns timestamptz
language sql immutable set search_path='' as $$
 select case when (at_time at time zone 'Australia/Brisbane')::time<time '10:00'
 then ((at_time at time zone 'Australia/Brisbane')::date+time '10:00') at time zone 'Australia/Brisbane'
 when (at_time at time zone 'Australia/Brisbane')::time>=time '20:00'
 then (((at_time at time zone 'Australia/Brisbane')::date+1)+time '10:00') at time zone 'Australia/Brisbane'
 else at_time end;
$$;
create function club_private.schedule_push_job() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous timestamptz;
begin
 if new.kind in ('chat_message','event_changed','gallery_photos') then
  select max(dispatched_at) into previous from club_private.push_jobs j where j.member_id=new.member_id and j.kind=new.kind
  and j.channel_id is not distinct from new.channel_id and j.event_id is not distinct from new.event_id;
  new.due_at:=greatest(now()+case when new.kind='gallery_photos' then interval '15 minutes' else interval '30 seconds' end,
    coalesce(previous+'1 second'::interval+case when new.kind='gallery_photos' then interval '6 hours' else interval '2 minutes' end,'-infinity'::timestamptz));
  if new.kind='gallery_photos' then new.due_at:=club_private.gallery_delivery_time(new.due_at); end if;
 end if;
 return new;
end;
$$;
create trigger schedule_push_job before insert on club_private.push_jobs for each row execute function club_private.schedule_push_job();
create function club_private.gallery_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient record; event public.events;
begin
 if new.published_at is null or old.published_at is not null then return new; end if;
 insert into club_private.gallery_activity(event_id,member_id,contributed_at) values(new.event_id,new.owner_id,new.published_at)
 on conflict(event_id,member_id) do update set contributed_at=coalesce(gallery_activity.contributed_at,excluded.contributed_at);
 select * into event from public.events where id=new.event_id;
 for recipient in select member_id from club_private.hike_checkins where event_id=new.event_id and member_id<>new.owner_id
 loop
  if club_private.gallery_notification_recipient(new.event_id,recipient.member_id) then
   insert into club_private.push_jobs(dedupe_key,event_id,member_id,kind,audience,event_date,title,body,photo_id,expires_at)
   values('gallery-photo:'||new.id||':'||recipient.member_id,new.event_id,recipient.member_id,'gallery_photos','attendee',event.start_date,event.title,'New photos in the album',new.id,now()+interval '2 days') on conflict(dedupe_key) do nothing;
  end if;
 end loop;
 return new;
end;
$$;
create trigger gallery_push after update of published_at on club_private.gallery_photos for each row execute function club_private.gallery_push_trigger();
create function club_private.enqueue_gallery_reminders(at_time timestamptz default now()) returns void
language plpgsql security definer set search_path='' as $$
declare row record;
begin
 -- One reminder, with a short catch-up window for offline attendance syncing later.
 if (at_time at time zone 'Australia/Brisbane')::time<time '10:00' or (at_time at time zone 'Australia/Brisbane')::time>=time '20:00' then return; end if;
 for row in select e.id,e.title,coalesce(e.end_date,e.start_date) as final_date,c.member_id from public.events e
 join club_private.hike_checkins c on c.event_id=e.id
 where e.published and e.cancelled_at is null
 and at_time>=((coalesce(e.end_date,e.start_date)+1)+time '10:00') at time zone 'Australia/Brisbane'
 and at_time<((coalesce(e.end_date,e.start_date)+4)+time '00:00') at time zone 'Australia/Brisbane'
 and club_private.gallery_notification_recipient(e.id,c.member_id)
 and not exists(select 1 from club_private.gallery_activity a where a.event_id=e.id and a.member_id=c.member_id and a.contributed_at is not null)
 loop
  insert into club_private.push_jobs(dedupe_key,event_id,member_id,kind,audience,event_date,title,body,expires_at)
  values('gallery-reminder:'||row.id||':'||row.member_id,row.id,row.member_id,'gallery_contribution_reminder','attendee',row.final_date,'Got any photos?',
   'Add your photos from '||row.title||'.',((row.final_date+4)+time '00:00') at time zone 'Australia/Brisbane') on conflict(dedupe_key) do nothing;
 end loop;
end;
$$;
-- Check each original job, not merely the newest message in a bundle.
create function club_private.push_item_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select case when job.kind='chat_message' then job.expires_at>now() and club_private.chat_recipient(job.channel_id,job.member_id)
  and club_private.chat_notification_allowed(job.message_id,job.member_id)
  and exists(select 1 from club_private.chat_messages m where m.id=job.message_id and m.deleted_at is null and not m.system
  and not exists(select 1 from club_private.chat_reads r where r.channel_id=job.channel_id and r.member_id=job.member_id and r.last_seq>=m.seq))
 when job.kind='gallery_photos' then job.expires_at>now() and club_private.gallery_notification_recipient(job.event_id,job.member_id)
  and not exists(select 1 from club_private.push_jobs reminder join public.events e on e.id=reminder.event_id
   where reminder.kind='gallery_contribution_reminder' and reminder.event_id=job.event_id and reminder.member_id=job.member_id
   and reminder.created_at>now()-interval '6 hours' and reminder.expires_at>now() and coalesce(e.end_date,e.start_date)=reminder.event_date
   and not exists(select 1 from club_private.gallery_activity a where a.event_id=job.event_id and a.member_id=job.member_id and a.contributed_at is not null))
  and exists(select 1 from club_private.gallery_photos p where p.id=job.photo_id and p.published_at is not null and p.deleting_at is null
   and p.publication_order>coalesce((select seen_seq from club_private.gallery_activity where event_id=job.event_id and member_id=job.member_id),0))
 when job.kind='gallery_contribution_reminder' then job.expires_at>now() and club_private.gallery_notification_recipient(job.event_id,job.member_id)
  and exists(select 1 from public.events e where e.id=job.event_id and coalesce(e.end_date,e.start_date)=job.event_date)
  and not exists(select 1 from club_private.gallery_activity a where a.event_id=job.event_id and a.member_id=job.member_id and a.contributed_at is not null)
 else club_private.event_push_job_relevant(job) end;
$$;
create or replace function club_private.push_job_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.push_item_relevant(job) or exists(select 1 from club_private.push_jobs child where child.batched_into=job.id and club_private.push_item_relevant(child));
$$;
create function club_private.push_batch_body(job club_private.push_jobs) returns text
language plpgsql stable security definer set search_path='' as $$
declare count_items integer; personal boolean; everyone boolean;
begin
 if job.kind not in ('chat_message','gallery_photos') then return job.body; end if;
 select count(*)::int,coalesce(bool_or(j.member_id=any(m.mention_ids) and position('@'||(select name from public.members where id=j.member_id) in m.body)>0),false),coalesce(bool_or(m.mention_everyone and club_private.chat_has_everyone(m.body)),false)
 into count_items,personal,everyone from club_private.push_jobs j left join club_private.chat_messages m on m.id=j.message_id
 where (j.id=job.id or j.batched_into=job.id) and club_private.push_item_relevant(j);
 if job.kind='gallery_photos' then return count_items||case when count_items=1 then ' new photo in the album' else ' new photos in the album' end; end if;
 if count_items=1 then return case when personal then 'Mentioned you' when everyone then 'Mentioned everyone' else 'New message' end; end if;
 return count_items||' new messages'||case when personal then ' · You were mentioned' when everyone then ' · Includes @everyone' else '' end;
end;
$$;
create or replace function public.claim_push_deliveries() returns jsonb
language plpgsql security definer set search_path='' as $$
declare claimed jsonb; group_row record; head uuid;
begin
 perform pg_advisory_xact_lock(20261117,26);
 perform club_private.enqueue_event_reminders();
 perform club_private.enqueue_gallery_reminders();
 -- Recheck cooldowns at claim time too: a producer may have committed after the preceding batch.
 update club_private.push_jobs j set due_at=case when j.kind='gallery_photos' then club_private.gallery_delivery_time(greatest(j.due_at,latest.dispatched_at+interval '6 hours 1 second'))
 else greatest(j.due_at,latest.dispatched_at+interval '2 minutes 1 second') end
 from (select member_id,kind,channel_id,event_id,max(dispatched_at) as dispatched_at from club_private.push_jobs where dispatched_at is not null and kind in ('chat_message','gallery_photos','event_changed') group by member_id,kind,channel_id,event_id) latest
 where not j.expanded and j.batched_into is null and j.member_id=latest.member_id and j.kind=latest.kind
 and j.channel_id is not distinct from latest.channel_id and j.event_id is not distinct from latest.event_id;
 -- Coalesce bursts only when their first job is due. New messages cannot postpone that deadline.
 for group_row in select member_id,kind,channel_id,event_id from club_private.push_jobs j
 where not expanded and batched_into is null and kind in ('chat_message','gallery_photos','event_changed') and club_private.push_item_relevant(j)
 group by member_id,kind,channel_id,event_id having min(due_at)<=now()
 loop
  select id into head from club_private.push_jobs j where not expanded and batched_into is null
   and j.member_id=group_row.member_id and j.kind=group_row.kind and j.channel_id is not distinct from group_row.channel_id and j.event_id is not distinct from group_row.event_id
   and club_private.push_item_relevant(j) order by due_at,created_at,id limit 1 for update;
  update club_private.push_jobs j set batched_into=head,expanded=true where not expanded and id<>head and batched_into is null
   and j.member_id=group_row.member_id and j.kind=group_row.kind and j.channel_id is not distinct from group_row.channel_id and j.event_id is not distinct from group_row.event_id
   and club_private.push_item_relevant(j);
 end loop;
 insert into club_private.push_deliveries(job_id,device_id,token)
 select j.id,d.id,d.token from club_private.push_jobs j join club_private.push_devices d on d.member_id=j.member_id
 join auth.sessions s on s.id=d.session_id and s.user_id=d.member_id
 where not j.expanded and j.due_at<=now() and j.batched_into is null and club_private.push_job_relevant(j) and d.enabled and (s.not_after is null or s.not_after>now())
 and d.updated_at>now()-interval '90 days' on conflict do nothing;
 update club_private.push_jobs j set expanded=true,dispatched_at=case when exists(select 1 from club_private.push_deliveries d where d.job_id=j.id) then now() else null end where not expanded and due_at<=now();
 update club_private.push_deliveries d set state='skipped',lease=null where d.state in ('pending','sending') and
 not exists(select 1 from club_private.push_jobs j join club_private.push_devices p on p.id=d.device_id
 join auth.sessions s on s.id=p.session_id and s.user_id=p.member_id
 where j.id=d.job_id and p.member_id=j.member_id and p.token=d.token and p.enabled
 and (s.not_after is null or s.not_after>now()) and club_private.push_job_relevant(j));
 update club_private.push_deliveries set state='failed',lease=null,last_error='Retry limit reached'
 where state in ('pending','sending') and attempts>=5 and available_at<=now();
 with due as (select id from club_private.push_deliveries where state in ('pending','sending') and available_at<=now() and attempts<5 order by available_at limit 100 for update skip locked),
 claimed as (update club_private.push_deliveries d set state='sending',lease=gen_random_uuid(),attempts=attempts+1,available_at=now()+interval '5 minutes'
 from due where d.id=due.id returning d.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'to',c.token,'title',j.title,'body',club_private.push_batch_body(j),
 'ttl',greatest(0,least(86400,extract(epoch from j.expires_at-now())::int)),
 'threadId','ghc-'||md5(j.member_id::text||':'||case when j.kind='chat_message' then 'chat:'||j.channel_id when j.kind like 'gallery_%' then 'gallery:'||j.event_id else 'event:'||j.event_id end),
 'collapseId','ghc-'||md5(j.member_id::text||':'||j.kind||':'||coalesce(j.channel_id,j.event_id)::text),
 'data',jsonb_build_object('notificationId',j.id,'memberId',j.member_id,'eventId',j.event_id,'kind',j.kind)||case when j.kind='chat_message' then jsonb_build_object('channelId',j.channel_id) else '{}'::jsonb end)), '[]'::jsonb)
 into claimed from claimed c join club_private.push_jobs j on j.id=c.job_id;
 return claimed;
end;
$$;
revoke all on function public.gallery_seen(uuid,bigint) from public,anon;
grant execute on function public.gallery_seen(uuid,bigint) to authenticated;
revoke all on function club_private.gallery_notification_recipient(uuid,uuid),club_private.gallery_delivery_time(timestamptz),club_private.schedule_push_job(),club_private.gallery_push_trigger(),club_private.enqueue_gallery_reminders(timestamptz),club_private.push_item_relevant(club_private.push_jobs),club_private.push_batch_body(club_private.push_jobs) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
