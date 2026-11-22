begin;

alter table public.events add column registration_mode text not null default 'open'
  check (registration_mode in ('open','approval'));

create table club_private.event_meetups (
  event_id uuid primary key references public.events(id) on delete cascade,
  meeting_point text not null default '' check (length(meeting_point) <= 500),
  time_label text not null default '' check (length(time_label) <= 200)
);
insert into club_private.event_meetups(event_id,meeting_point,time_label)
  select id,meeting_point,time_label from public.events;
-- Preserve the values in the private table before removing their public exposure.
alter table public.events drop column meeting_point, drop column time_label;

create table club_private.event_registrations (
  event_id uuid not null references public.events(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  status text not null check (status in ('pending','confirmed','declined','cancelled')),
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete set null,
  primary key (event_id,member_id)
);
create index event_registrations_member on club_private.event_registrations(member_id,event_id);
alter table club_private.event_meetups enable row level security;
alter table club_private.event_registrations enable row level security;
revoke all on club_private.event_meetups, club_private.event_registrations from public, anon, authenticated;

create function public.app_events(event_id uuid default null, include_drafts boolean default false)
returns table (
 id uuid,title text,start_date date,end_date date,place text,detail text,description text,
 kind text,difficulty text,distance text,image_url text,apply_url text,published boolean,
 updated_at timestamptz,registration_mode text,registration_status text,
 meeting_point text,time_label text,details_unlocked boolean
)
language sql stable security definer set search_path = '' as $$
 with viewer as (select club_private.student_identity() is not null as student,
   club_private.is_officer() as officer, (select auth.uid()) as uid)
 select e.id,e.title,e.start_date,e.end_date,e.place,e.detail,e.description,e.kind,
   e.difficulty,e.distance,e.image_url,e.apply_url,e.published,e.updated_at,e.registration_mode,
   coalesce(r.status,'none'),
   case when (v.officer and include_drafts) or r.status='confirmed' then coalesce(m.meeting_point,'') else '' end,
   case when (v.officer and include_drafts) or r.status='confirmed' then coalesce(m.time_label,'') else '' end,
   coalesce((v.officer and include_drafts) or r.status='confirmed',false)
 from public.events e cross join viewer v
 left join club_private.event_meetups m on m.event_id=e.id
 left join club_private.event_registrations r on r.event_id=e.id and r.member_id=v.uid
 where v.student and (e.published or (include_drafts and v.officer))
   and (app_events.event_id is null or e.id=app_events.event_id)
 order by e.start_date,e.id;
$$;

create function public.register_for_event(event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare hike public.events; existing_status text; next_status text;
begin
 if club_private.student_identity() is null then raise exception 'Sign in with your Griffith student account.' using errcode='42501'; end if;
 if not exists (select 1 from public.members m where m.id=auth.uid() and m.status='active'
   and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
   raise exception 'An active membership is required to register.' using errcode='42501'; end if;
 select * into hike from public.events e where e.id=register_for_event.event_id for update;
 if not found or not hike.published then raise exception 'This event is unavailable.' using errcode='22023'; end if;
 if coalesce(hike.end_date,hike.start_date) < (now() at time zone 'Australia/Brisbane')::date then
   raise exception 'Registration has closed.' using errcode='22023'; end if;
 select r.status into existing_status from club_private.event_registrations r
   where r.event_id=hike.id and r.member_id=auth.uid();
 -- Retries never replace an officer's decision or create duplicate registrations.
 if existing_status in ('pending','confirmed','declined') then return; end if;
 next_status := case when hike.registration_mode='approval' then 'pending' else 'confirmed' end;
 insert into club_private.event_registrations(event_id,member_id,status)
 values(hike.id,auth.uid(),next_status)
 on conflict on constraint event_registrations_pkey do update
 set status=excluded.status,requested_at=now(),updated_at=now(),decided_by=null;
end;
$$;

create function public.cancel_event_registration(event_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if club_private.student_identity() is null then raise exception 'Sign in first.' using errcode='42501'; end if;
 perform 1 from public.events e where e.id=cancel_event_registration.event_id for update;
 update club_private.event_registrations r set status='cancelled',updated_at=now(),decided_by=null
 where r.event_id=cancel_event_registration.event_id and r.member_id=auth.uid() and r.status in ('pending','confirmed');
end;
$$;

create function public.set_event_registration(event_id uuid, member_id uuid, new_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not club_private.is_officer() then raise exception 'Officer access required.' using errcode='42501'; end if;
 if new_status is null or new_status not in ('confirmed','declined') then raise exception 'Choose approve or decline.' using errcode='22023'; end if;
 perform 1 from public.events e where e.id=set_event_registration.event_id for update;
 if new_status='confirmed' and not exists(select 1 from public.members m where m.id=set_event_registration.member_id
   and m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)) then
   raise exception 'This member no longer has an active membership.' using errcode='22023'; end if;
 update club_private.event_registrations r set status=new_status,updated_at=now(),decided_by=auth.uid()
 where r.event_id=set_event_registration.event_id and r.member_id=set_event_registration.member_id
   and r.status in ('pending','confirmed','declined');
 if not found then raise exception 'This request was cancelled or does not exist. Refresh the list.' using errcode='22023'; end if;
end;
$$;

create function public.event_registrations(event_id uuid)
returns table (member_id uuid,name text,number text,phone text,status text,requested_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not club_private.is_officer() then raise exception 'Officer access required.' using errcode='42501'; end if;
 return query select m.id,m.name,m.number,m.phone,r.status,r.requested_at
 from club_private.event_registrations r join public.members m on m.id=r.member_id
 where r.event_id=event_registrations.event_id and r.status <> 'cancelled'
 -- Alphabetical order deliberately does not suggest first-come allocation.
 order by m.name,m.id;
end;
$$;

create function public.save_app_event(event_data jsonb, event_id uuid default null, expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; current_version timestamptz;
begin
 if not club_private.is_officer() then raise exception 'Officer access required.' using errcode='42501'; end if;
 if event_id is not null then
   select e.updated_at into current_version from public.events e where e.id=save_app_event.event_id for update;
   if not found or expected_updated_at is null or current_version <> expected_updated_at then
     raise exception 'This event changed. Reopen it before saving.' using errcode='40001'; end if;
 end if;
 saved_id := coalesce(event_id,gen_random_uuid());
 insert into public.events(id,title,start_date,end_date,place,detail,description,kind,difficulty,distance,image_url,apply_url,published,registration_mode)
 values(saved_id,btrim(event_data->>'title'),(event_data->>'start_date')::date,nullif(event_data->>'end_date','')::date,
 btrim(event_data->>'place'),coalesce(event_data->>'detail',''),coalesce(event_data->>'description',''),
 event_data->>'kind',nullif(event_data->>'difficulty',''),coalesce(event_data->>'distance',''),
 nullif(event_data->>'image_url',''),nullif(event_data->>'apply_url',''),coalesce((event_data->>'published')::boolean,false),
 coalesce(event_data->>'registration_mode','open'))
 on conflict (id) do update set title=excluded.title,start_date=excluded.start_date,end_date=excluded.end_date,
 place=excluded.place,detail=excluded.detail,description=excluded.description,kind=excluded.kind,
 difficulty=excluded.difficulty,distance=excluded.distance,image_url=excluded.image_url,apply_url=excluded.apply_url,
 published=excluded.published,registration_mode=excluded.registration_mode;
 insert into club_private.event_meetups(event_id,meeting_point,time_label)
 values(saved_id,coalesce(event_data->>'meeting_point',''),coalesce(event_data->>'time_label',''))
 on conflict on constraint event_meetups_pkey do update set meeting_point=excluded.meeting_point,time_label=excluded.time_label;
 return saved_id;
end;
$$;

revoke all on function public.app_events(uuid,boolean),public.register_for_event(uuid),
 public.cancel_event_registration(uuid),public.set_event_registration(uuid,uuid,text),
 public.event_registrations(uuid),public.save_app_event(jsonb,uuid,timestamptz) from public,anon;
grant execute on function public.app_events(uuid,boolean),public.register_for_event(uuid),
 public.cancel_event_registration(uuid),public.set_event_registration(uuid,uuid,text),
 public.event_registrations(uuid),public.save_app_event(jsonb,uuid,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
