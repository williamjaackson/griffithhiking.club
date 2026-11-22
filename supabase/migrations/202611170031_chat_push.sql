begin;
alter table club_private.push_jobs alter column event_id drop not null;
alter table club_private.push_jobs alter column event_date drop not null;
alter table club_private.push_jobs add column channel_id uuid references club_private.chat_channels(id) on delete cascade;
alter table club_private.push_jobs add column message_id uuid references club_private.chat_messages(id) on delete cascade;
alter table club_private.push_jobs drop constraint push_jobs_kind_check;
alter table club_private.push_jobs add check(kind in ('event_published','registration_approved','application_declined','registration_removed','event_changed','event_cancelled','event_reminder','draft_created','chat_message'));
alter table club_private.push_jobs drop constraint push_jobs_audience_check;
alter table club_private.push_jobs add check(audience in ('member','confirmed','pending','declined','admin','chat'));
alter table club_private.push_jobs add check((kind='chat_message' and channel_id is not null and message_id is not null and audience='chat') or (kind<>'chat_message' and event_id is not null and event_date is not null));
create function club_private.chat_recipient(channel uuid,recipient uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.push_member_active(recipient) and exists(select 1 from club_private.chat_channels c where c.id=channel and (
 c.kind='announcements' or (c.kind='dm' and recipient in(c.member_a,c.member_b))
 or (c.kind='event' and exists(select 1 from public.events e where e.id=c.event_id and e.published and e.cancelled_at is null) and club_private.chat_event_member(c.event_id,recipient))));
$$;
create function club_private.chat_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare c club_private.chat_channels; recipient record; heading text;
begin
 if new.system or new.author_id is null then return new; end if;
 select * into c from club_private.chat_channels where id=new.channel_id;
 heading:=case c.kind when 'announcements' then 'Announcements' when 'event' then (select title from public.events where id=c.event_id) else (select name from public.members where id=new.author_id) end;
 for recipient in select id from public.members m where m.id<>new.author_id and club_private.chat_recipient(c.id,m.id)
 and not exists(select 1 from club_private.chat_settings where channel_id=c.id and member_id=m.id and muted)
 loop
 insert into club_private.push_jobs(dedupe_key,member_id,kind,audience,channel_id,message_id,title,body,expires_at)
 values('chat:'||new.id||':'||recipient.id,recipient.id,'chat_message','chat',c.id,new.id,heading,'New message',now()+interval '2 days') on conflict(dedupe_key) do nothing;
 end loop;
 return new;
end;
$$;
create trigger chat_push after insert on club_private.chat_messages for each row execute function club_private.chat_push_trigger();
alter function club_private.push_job_relevant(club_private.push_jobs) rename to event_push_job_relevant;
create function club_private.push_job_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select case when job.kind<>'chat_message' then club_private.event_push_job_relevant(job)
 else job.expires_at>now() and club_private.chat_recipient(job.channel_id,job.member_id)
 and not exists(select 1 from club_private.chat_settings where channel_id=job.channel_id and member_id=job.member_id and muted)
 and exists(select 1 from club_private.chat_messages m where m.id=job.message_id and m.deleted_at is null and not m.system
 and not exists(select 1 from club_private.chat_reads r where r.channel_id=job.channel_id and r.member_id=job.member_id and r.last_seq>=m.seq)) end;
$$;
create or replace function public.claim_push_deliveries() returns jsonb
language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
 perform pg_advisory_xact_lock(20261117,26);
 perform club_private.enqueue_event_reminders();
 insert into club_private.push_deliveries(job_id,device_id,token)
 select j.id,d.id,d.token from club_private.push_jobs j join club_private.push_devices d on d.member_id=j.member_id
 join auth.sessions s on s.id=d.session_id and s.user_id=d.member_id
 where not j.expanded and club_private.push_job_relevant(j) and d.enabled and (s.not_after is null or s.not_after>now())
 and d.updated_at>now()-interval '90 days' on conflict do nothing;
 update club_private.push_jobs set expanded=true where not expanded;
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
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lease',c.lease,'to',c.token,'title',j.title,'body',j.body,
 'ttl',greatest(0,least(86400,extract(epoch from j.expires_at-now())::int)),
 'data',jsonb_build_object('notificationId',j.id,'memberId',j.member_id,'eventId',j.event_id,'kind',j.kind)||case when j.kind='chat_message' then jsonb_build_object('channelId',j.channel_id,'messageId',j.message_id) else '{}'::jsonb end)), '[]'::jsonb)
 into claimed from claimed c join club_private.push_jobs j on j.id=c.job_id;
 return claimed;
end;
$$;

revoke all on function club_private.chat_recipient(uuid,uuid),club_private.chat_push_trigger(),club_private.push_job_relevant(club_private.push_jobs) from public,anon,authenticated;
commit;
