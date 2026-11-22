begin;
alter table public.events add column cancelled_at timestamptz;

-- Push-only delivery state. None of these tables form a member-visible inbox.
create table club_private.push_devices (
 id uuid primary key, member_id uuid not null references public.members(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 token text not null unique check(token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'),
 platform text not null check(platform in ('ios','android')),
 enabled boolean not null default true, updated_at timestamptz not null default now()
);
create table club_private.push_jobs (
 id uuid primary key default gen_random_uuid(), dedupe_key text not null unique,
 event_id uuid not null references public.events(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 kind text not null check(kind in ('event_published','registration_approved','application_declined','registration_removed','event_changed','event_cancelled','event_reminder','draft_created')),
 audience text not null check(audience in ('member','confirmed','pending','declined','admin')),
 event_date date not null, registration_version timestamptz,
 title text not null, body text not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 expanded boolean not null default false
);
create table club_private.push_deliveries (
 id uuid primary key default gen_random_uuid(), job_id uuid not null references club_private.push_jobs(id) on delete cascade,
 device_id uuid not null references club_private.push_devices(id) on delete cascade,
 -- Bind deliveries to the token and account at enqueue time; token rotation cannot retarget them.
 token text not null, state text not null default 'pending' check(state in ('pending','sending','receipt','checking','sent','skipped','failed')),
 attempts integer not null default 0, receipt_attempts integer not null default 0,
 ticket_id text, lease uuid, available_at timestamptz not null default now(), last_error text,
 unique(job_id,device_id)
);
create index push_ready on club_private.push_deliveries(available_at) where state in ('pending','sending','receipt','checking');
create table club_private.push_worker_config (
 singleton boolean primary key default true check(singleton),
 secret text not null default encode(extensions.gen_random_bytes(32),'hex'),
 project_url text check(project_url ~ '^https://[a-z0-9]+\.supabase\.co$'),
 enabled boolean not null default false
);
insert into club_private.push_worker_config(singleton) values(true);
alter table club_private.push_devices enable row level security;
alter table club_private.push_jobs enable row level security;
alter table club_private.push_deliveries enable row level security;
alter table club_private.push_worker_config enable row level security;
revoke all on club_private.push_devices,club_private.push_jobs,club_private.push_deliveries,club_private.push_worker_config from public,anon,authenticated;

create function club_private.push_member_active(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m join auth.users u on u.id=m.id
 where m.id=target and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)
 and (u.banned_until is null or u.banned_until<now()) and not(coalesce(u.raw_app_meta_data,'{}'::jsonb) ? 'ghc_test_fixture')
 and exists(select 1 from auth.identities i where i.user_id=m.id and i.provider='azure'
 and i.identity_data->>'iss'='https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
 and i.identity_data->'custom_claims'->>'tid'='5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
 and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 and lower(i.identity_data->>'preferred_username') ~ '^[a-z0-9]+([._-][a-z0-9]+)*@griffithuni\.edu\.au$'));
$$;
create function public.register_push_device(device_id uuid,push_token text,device_platform text) returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
 if not club_private.push_member_active(auth.uid()) or club_private.student_identity() is null
 or not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=auth.uid() and (s.not_after is null or s.not_after>now())) then
 raise exception 'Sign in with an active membership.' using errcode='42501'; end if;
 if push_token is null or length(push_token)>250 or push_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'
 or device_platform not in ('ios','android') or device_id is null then raise exception 'Invalid push device.' using errcode='22023'; end if;
 -- Clear the old binding and all unsent deliveries before assigning this installation.
 delete from club_private.push_devices d where (d.id=device_id or d.token=push_token)
 and (d.member_id<>auth.uid() or d.session_id<>sid or d.token<>push_token or d.id<>device_id);
 if (select count(*) from club_private.push_devices where member_id=auth.uid() and id<>device_id)>=10 then
 raise exception 'Too many registered devices.' using errcode='22023'; end if;
 insert into club_private.push_devices(id,member_id,session_id,token,platform)
 values(device_id,auth.uid(),sid,push_token,device_platform)
 on conflict(id) do update set enabled=true,updated_at=now();
end;
$$;
create function public.unregister_push_device(device_id uuid) returns void
language sql security definer set search_path='' as $$
 delete from club_private.push_devices d where d.id=device_id and d.member_id=auth.uid();
$$;
revoke all on function public.register_push_device(uuid,text,text),public.unregister_push_device(uuid) from public,anon;
grant execute on function public.register_push_device(uuid,text,text),public.unregister_push_device(uuid) to authenticated;

create function club_private.queue_push(eid uuid,recipient uuid,notification_kind text,target_audience text,revision text,message_title text,message_body text,registration_revision timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare event public.events;
begin
 if recipient=auth.uid() or not club_private.push_member_active(recipient) then return; end if;
 select * into event from public.events where id=eid;
 if not found then return; end if;
 insert into club_private.push_jobs(dedupe_key,event_id,member_id,kind,audience,event_date,title,body,registration_version,expires_at)
 values(notification_kind||':'||eid||':'||recipient||':'||revision,eid,recipient,notification_kind,target_audience,event.start_date,message_title,message_body,registration_revision,
 case when notification_kind='event_reminder' then event.start_date::timestamp at time zone 'Australia/Brisbane' else now()+interval '2 days' end)
 on conflict(dedupe_key) do nothing;
end;
$$;
create function club_private.event_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient record; k text; a text; revision text; heading text; message text; public_change boolean:=false;
begin
 revision:=txid_current()::text;
 if tg_op='INSERT' then
  if new.published or auth.uid() is null or club_private.member_role()<>'manager' then return new; end if;
  k:='draft_created'; heading:='New draft event'; message:=new.title||' is ready to review.';
 elsif old.cancelled_at is null and new.cancelled_at is not null then
  k:='event_cancelled'; heading:='Event cancelled'; message:=new.title||' has been cancelled.';
 elsif not old.published and new.published then
  k:='event_published'; heading:='New event'; message:=new.title;
 elsif old.published and new.published and new.cancelled_at is null and
  (new.start_date,new.end_date,new.place) is distinct from (old.start_date,old.end_date,old.place) then
  k:='event_changed'; heading:='Event details changed'; message:='Details for '||new.title||' have changed. Open the event for the latest information.';
  public_change:=true;
 else return new; end if;
 for recipient in select m.id,r.status from public.members m
 left join club_private.event_registrations r on r.member_id=m.id and r.event_id=new.id
 where (k='draft_created' and exists(select 1 from club_private.officers o where o.user_id=m.id))
 or k='event_published' or (k in ('event_changed','event_cancelled') and r.status in ('pending','confirmed'))
 loop
  a:=case when k='draft_created' then 'admin' when k='event_published' then 'member' else recipient.status end;
  perform club_private.queue_push(new.id,recipient.id,k,a,revision,heading,message);
 end loop;
 return new;
end;
$$;
create trigger event_push after insert or update on public.events for each row execute function club_private.event_push_trigger();
create function club_private.meeting_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare event public.events; recipient record;
begin
 if tg_op='UPDATE' and (new.meeting_point,new.time_label) is not distinct from (old.meeting_point,old.time_label) then return new; end if;
 if tg_op='INSERT' and new.meeting_point='' and new.time_label='' then return new; end if;
 select * into event from public.events where id=new.event_id;
 if not event.published or event.cancelled_at is not null then return new; end if;
 for recipient in select member_id from club_private.event_registrations where event_id=new.event_id and status='confirmed' loop
  -- Same key as public changes in this transaction: one update per person.
  perform club_private.queue_push(event.id,recipient.member_id,'event_changed','confirmed',txid_current()::text,'Event details changed',
   'Details for '||event.title||' have changed. Open the event for the latest information.');
 end loop;
 return new;
end;
$$;
create trigger meeting_push after insert or update on club_private.event_meetups for each row execute function club_private.meeting_push_trigger();
create function club_private.registration_push_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare event public.events; k text; heading text;
begin
 if new.status=old.status or new.decided_by is null or new.status not in ('confirmed','declined') then return new; end if;
 select * into event from public.events where id=new.event_id;
 if event.cancelled_at is not null then return new; end if;
 if new.status='confirmed' then k:='registration_approved'; heading:='Registration approved';
 elsif old.status='confirmed' then k:='registration_removed'; heading:='Registration removed';
 else k:='application_declined'; heading:='Application declined'; end if;
 perform club_private.queue_push(event.id,new.member_id,k,new.status,new.updated_at::text,heading,
 case k when 'registration_approved' then 'Your place at '||event.title||' is confirmed.'
 when 'registration_removed' then 'Your registration for '||event.title||' has been removed.'
 else 'Your request for '||event.title||' was not approved.' end,new.updated_at);
 return new;
end;
$$;
create trigger registration_push after update on club_private.event_registrations for each row execute function club_private.registration_push_trigger();

create function public.cancel_app_event(event_id uuid,expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare event public.events;
begin
 perform pg_advisory_xact_lock(20261117,24);
 if not club_private.can_edit_events() or not club_private.is_officer() then raise exception 'Admin access required to cancel.' using errcode='42501'; end if;
 select * into event from public.events e where e.id=cancel_app_event.event_id for update;
 if not found or not event.published or event.cancelled_at is not null or expected_updated_at is null or event.updated_at<>expected_updated_at then
 raise exception 'This event changed. Reopen it before cancelling.' using errcode='40001'; end if;
 update public.events set cancelled_at=clock_timestamp() where id=event.id;
end;
$$;
revoke all on function public.cancel_app_event(uuid,timestamptz) from public,anon;
grant execute on function public.cancel_app_event(uuid,timestamptz) to authenticated;
-- Guards also protect older clients and direct writes.
create function club_private.guard_cancelled_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='events' then
  if tg_op='DELETE' then
   if old.published and coalesce(old.end_date,old.start_date)>=(now() at time zone 'Australia/Brisbane')::date then
    raise exception 'Cancel published upcoming events instead of deleting them.' using errcode='22023'; end if;
   return old;
  end if;
  if old.cancelled_at is not null then raise exception 'This event has been cancelled.' using errcode='22023'; end if;
  return new;
 end if;
 -- Withdrawals remain possible; approvals and new registrations do not.
 if new.status in ('pending','confirmed') and exists(select 1 from public.events where id=new.event_id and cancelled_at is not null) then
  raise exception 'This event has been cancelled.' using errcode='22023'; end if;
 return new;
end;
$$;
create trigger guard_cancelled_event before update or delete on public.events for each row execute function club_private.guard_cancelled_event();
create trigger guard_cancelled_registration before insert or update on club_private.event_registrations for each row execute function club_private.guard_cancelled_event();

-- Preview reports recipients, not a promise of delivery to their devices.
create function public.event_notification_audience(event_id uuid,action text,include_pending boolean default false) returns integer
language plpgsql stable security definer set search_path='' as $$
begin
 if not club_private.can_edit_events() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 if action='publish' then
  if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
  return (select count(*)::int from public.members m where m.id<>auth.uid() and club_private.push_member_active(m.id));
 elsif action in ('change','cancel') then
  return (select count(*)::int from club_private.event_registrations r where r.event_id=event_notification_audience.event_id and r.member_id<>auth.uid()
   and (r.status='confirmed' or ((include_pending or action='cancel') and r.status='pending')) and club_private.push_member_active(r.member_id));
 else raise exception 'Unknown notification action.' using errcode='22023'; end if;
end;
$$;
revoke all on function public.event_notification_audience(uuid,text,boolean) from public,anon;
grant execute on function public.event_notification_audience(uuid,text,boolean) to authenticated;

create function club_private.push_job_relevant(job club_private.push_jobs) returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.push_member_active(job.member_id) and job.expires_at>now() and exists(
 select 1 from public.events e left join club_private.event_registrations r on r.event_id=e.id and r.member_id=job.member_id
 where e.id=job.event_id
 and (case when job.kind='event_cancelled' then e.cancelled_at is not null
 when job.kind='draft_created' then not e.published and exists(select 1 from club_private.officers where user_id=job.member_id)
 else e.published and e.cancelled_at is null end)
 and (job.audience in ('member','admin') or r.status=job.audience
  or (job.kind in ('event_changed','event_cancelled') and job.audience='pending' and r.status='confirmed'))
 and (job.registration_version is null or r.updated_at=job.registration_version)
 and (job.kind<>'event_reminder' or e.start_date=job.event_date));
$$;
create function club_private.enqueue_event_reminders(at_time timestamptz default now()) returns void
language plpgsql security definer set search_path='' as $$
declare row record;
begin
 for row in select e.id,e.title,e.start_date,r.member_id from public.events e
 join club_private.event_registrations r on r.event_id=e.id and r.status='confirmed'
 where e.published and e.cancelled_at is null and
 at_time>=((e.start_date-1)+time '18:00') at time zone 'Australia/Brisbane'
 and at_time<((e.start_date-1)+time '20:00') at time zone 'Australia/Brisbane'
 loop
  perform club_private.queue_push(row.id,row.member_id,'event_reminder','confirmed',row.start_date::text,'Event tomorrow',row.title||' is tomorrow. Check the event for meeting details.');
 end loop;
end;
$$;

-- Only the service role can lease work. A lease makes overlapping cron runs safe.
create function public.claim_push_deliveries() returns jsonb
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
 'data',jsonb_build_object('notificationId',j.id,'memberId',j.member_id,'eventId',j.event_id,'kind',j.kind))), '[]'::jsonb)
 into claimed from claimed c join club_private.push_jobs j on j.id=c.job_id;
 return claimed;
end;
$$;
create function public.finish_push_delivery(delivery_id uuid,delivery_lease uuid,result text,ticket text default null,error_code text default null) returns void
language plpgsql security definer set search_path='' as $$
declare d club_private.push_deliveries;
begin
 select * into d from club_private.push_deliveries where id=delivery_id and lease=delivery_lease and state in ('sending','checking') for update;
 if not found then return; end if;
 if error_code='DeviceNotRegistered' then update club_private.push_devices set enabled=false where id=d.device_id and token=d.token; end if;
 if result not in ('ticket','sent','retry','failed','receipt_retry') then raise exception 'Invalid result'; end if;
 update club_private.push_deliveries set state=case result when 'ticket' then 'receipt' when 'retry' then 'pending' when 'receipt_retry' then 'receipt' else result end,
 ticket_id=coalesce(ticket,ticket_id),lease=null,last_error=left(error_code,160),
 available_at=now()+case when result in ('ticket','receipt_retry') then interval '15 minutes' else interval '1 minute'*least(60,power(2,d.attempts)) end
 where id=d.id;
end;
$$;
create function public.claim_push_receipts() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 update club_private.push_deliveries set state='failed',lease=null,last_error='Receipt unavailable'
 where state in ('receipt','checking') and receipt_attempts>=8 and available_at<=now();
 with due as (select id from club_private.push_deliveries where state in ('receipt','checking') and available_at<=now() and receipt_attempts<8 order by available_at limit 100 for update skip locked),
 claimed as (update club_private.push_deliveries d set state='checking',lease=gen_random_uuid(),receipt_attempts=receipt_attempts+1,available_at=now()+interval '5 minutes'
 from due where d.id=due.id returning d.*)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease,'ticketId',ticket_id)),'[]'::jsonb) into result from claimed;
 -- Enough history for operations without a permanent notification archive.
 delete from club_private.push_jobs where created_at<now()-interval '30 days';
 return result;
end;
$$;
create function public.authenticate_push_worker(worker_secret text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from club_private.push_worker_config where enabled and secret=worker_secret);
$$;
revoke all on function public.claim_push_deliveries(),public.finish_push_delivery(uuid,uuid,text,text,text),public.claim_push_receipts(),public.authenticate_push_worker(text) from public,anon,authenticated;
grant execute on function public.claim_push_deliveries(),public.finish_push_delivery(uuid,uuid,text,text,text),public.claim_push_receipts(),public.authenticate_push_worker(text) to service_role;
-- Private helpers must never be callable by members, including via inherited PUBLIC grants.
revoke all on function club_private.push_member_active(uuid),club_private.queue_push(uuid,uuid,text,text,text,text,text,timestamptz),club_private.event_push_trigger(),club_private.meeting_push_trigger(),club_private.registration_push_trigger(),club_private.guard_cancelled_event(),club_private.push_job_relevant(club_private.push_jobs),club_private.enqueue_event_reminders(timestamptz) from public,anon,authenticated;

drop function public.app_events(uuid,boolean);
create function public.app_events(event_id uuid default null, include_drafts boolean default false)
returns table (
 id uuid,title text,start_date date,end_date date,place text,detail text,description text,
 kind text,difficulty text,distance text,image_url text,apply_url text,published boolean,
 updated_at timestamptz,registration_mode text,registration_status text,
 meeting_point text,time_label text,details_unlocked boolean,organiser jsonb,cancelled_at timestamptz
)
language sql stable security definer set search_path = '' as $$
 with viewer as (select club_private.student_identity() is not null as student,
   club_private.can_edit_events() as editor, (select auth.uid()) as uid)
 select e.id,e.title,e.start_date,e.end_date,e.place,e.detail,e.description,e.kind,
   e.difficulty,e.distance,e.image_url,e.apply_url,e.published,e.updated_at,e.registration_mode,
   coalesce(r.status,'none'),
   case when (v.editor and include_drafts) or r.status='confirmed' then coalesce(m.meeting_point,'') else '' end,
   case when (v.editor and include_drafts) or r.status='confirmed' then coalesce(m.time_label,'') else '' end,
   coalesce((v.editor and include_drafts) or r.status='confirmed',false),
   case when organiser_member.id is not null then jsonb_build_object(
     'id',organiser_member.id,'name',organiser_member.name,'avatar_seed',public.avatar_seed(organiser_member),
     'role',case when organiser_admin.user_id is not null then 'admin' else coalesce(organiser_role.role,'default') end) else null end,e.cancelled_at
 from public.events e cross join viewer v
 left join club_private.event_meetups m on m.event_id=e.id
 left join club_private.event_registrations r on r.event_id=e.id and r.member_id=v.uid
 left join club_private.event_organisers eo on eo.event_id=e.id
 left join public.members organiser_member on organiser_member.id=eo.member_id
 left join club_private.officers organiser_admin on organiser_admin.user_id=organiser_member.id
 left join club_private.member_roles organiser_role on organiser_role.member_id=organiser_member.id
 where v.student and (e.published or (include_drafts and v.editor))
   and (app_events.event_id is null or e.id=app_events.event_id)
 order by e.start_date,e.id;
$$;

revoke all on function public.app_events(uuid,boolean) from public,anon;
grant execute on function public.app_events(uuid,boolean) to authenticated;


create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create function club_private.wake_push_worker() returns void
language plpgsql security definer set search_path='' as $$
declare cfg club_private.push_worker_config;
begin
 select * into cfg from club_private.push_worker_config where enabled and project_url is not null;
 if not found then return; end if;
 perform net.http_post(url:=cfg.project_url||'/functions/v1/push-notifications',
 headers:=jsonb_build_object('Content-Type','application/json','x-push-worker-secret',cfg.secret),body:='{}'::jsonb,timeout_milliseconds:=10000);
end;
$$;
revoke all on function club_private.wake_push_worker() from public,anon,authenticated;
select cron.schedule('ghc-push-notifications','* * * * *','select club_private.wake_push_worker()');
notify pgrst,'reload schema';
commit;
