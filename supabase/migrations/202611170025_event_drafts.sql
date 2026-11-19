begin;
-- Membership and identity checks apply to every management read and write.
create function club_private.can_edit_events() returns boolean
language sql stable security definer set search_path='' as $$
 select club_private.member_role() in ('admin','manager') and exists(
  select 1 from public.members m where m.id=auth.uid() and m.status='active'
  and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date));
$$;
revoke all on function club_private.can_edit_events() from public,anon,authenticated;

create or replace function public.organiser_options(search_query text default '')
returns table(id uuid,name text,avatar_seed text,role text)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not club_private.can_edit_events() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 if length(coalesce(search_query,''))>120 then raise exception 'Search is too long.' using errcode='22023'; end if;
 return query select m.id,m.name,public.avatar_seed(m),
   case when o.user_id is not null then 'admin' else coalesce(r.role,'default') end
 from public.members m
 left join club_private.officers o on o.user_id=m.id
 left join club_private.member_roles r on r.member_id=m.id
 where m.status='active'
   and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date)
   and position(lower(btrim(coalesce(search_query,''))) in lower(m.name))>0
 order by m.name,m.id limit 30;
end;
$$;
revoke all on function public.organiser_options(text) from public,anon;
grant execute on function public.organiser_options(text) to authenticated;

create or replace function club_private.save_app_event(event_data jsonb, event_id uuid default null, expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; current_version timestamptz; was_published boolean := false; desired_published boolean;
begin
 if not club_private.can_edit_events() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 if event_id is not null then
   select e.updated_at,e.published into current_version,was_published from public.events e where e.id=save_app_event.event_id for update;
   if not found or expected_updated_at is null or current_version <> expected_updated_at then
     raise exception 'This event changed. Reopen it before saving.' using errcode='40001'; end if;
 end if;
 desired_published:=coalesce((event_data->>'published')::boolean,was_published);
 if desired_published is distinct from was_published then
   raise exception 'Save a draft, then publish it using the publish action.' using errcode='42501'; end if;
 saved_id := coalesce(event_id,gen_random_uuid());
 insert into public.events(id,title,start_date,end_date,place,detail,description,kind,difficulty,distance,image_url,apply_url,published,registration_mode)
 values(saved_id,btrim(event_data->>'title'),(event_data->>'start_date')::date,nullif(event_data->>'end_date','')::date,
 btrim(event_data->>'place'),coalesce(event_data->>'detail',''),coalesce(event_data->>'description',''),
 event_data->>'kind',nullif(event_data->>'difficulty',''),coalesce(event_data->>'distance',''),
 nullif(event_data->>'image_url',''),nullif(event_data->>'apply_url',''),desired_published,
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

create or replace function public.save_app_event(event_data jsonb,event_id uuid default null,expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; chosen_organiser uuid; change_organiser boolean;
begin
 perform pg_advisory_xact_lock(20261117,24);
 if not club_private.can_edit_events() then raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 change_organiser := event_data ? 'organiser_id' or event_id is null;
 if change_organiser then
   chosen_organiser := case when event_data ? 'organiser_id' then nullif(event_data->>'organiser_id','')::uuid else auth.uid() end;
   if chosen_organiser is not null then
     perform 1 from public.members m where m.id=chosen_organiser
       and ((m.status='active' and (m.valid_until is null or m.valid_until >= (now() at time zone 'Australia/Brisbane')::date))
         or exists(select 1 from club_private.event_organisers eo where eo.event_id=save_app_event.event_id and eo.member_id=m.id))
       for key share;
     if not found then raise exception 'Choose an active member as the organiser.' using errcode='22023'; end if;
   end if;
 end if;
 saved_id := club_private.save_app_event(event_data,event_id,expected_updated_at);
 if change_organiser then
   insert into club_private.event_organisers(event_id,member_id) values(saved_id,chosen_organiser)
   on conflict on constraint event_organisers_pkey do update set member_id=excluded.member_id;
 end if;
 return saved_id;
end;
$$;
revoke all on function public.save_app_event(jsonb,uuid,timestamptz) from public,anon;
grant execute on function public.save_app_event(jsonb,uuid,timestamptz) to authenticated;

create or replace function public.app_events(event_id uuid default null, include_drafts boolean default false)
returns table (
 id uuid,title text,start_date date,end_date date,place text,detail text,description text,
 kind text,difficulty text,distance text,image_url text,apply_url text,published boolean,
 updated_at timestamptz,registration_mode text,registration_status text,
 meeting_point text,time_label text,details_unlocked boolean,organiser jsonb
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
     'role',case when organiser_admin.user_id is not null then 'admin' else coalesce(organiser_role.role,'default') end) else null end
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

-- Publishing is a separate admin action. It atomically saves the reviewed form.
create function public.publish_app_event(event_data jsonb,event_id uuid,expected_updated_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved_id uuid;
begin
 perform pg_advisory_xact_lock(20261117,24);
 if not club_private.can_edit_events() or not club_private.is_officer() then
  raise exception 'Admin access required to publish.' using errcode='42501'; end if;
 perform 1 from public.events e where e.id=publish_app_event.event_id and not e.published for update;
 if not found then raise exception 'This draft is no longer available. Reopen the event.' using errcode='40001'; end if;
 saved_id:=public.save_app_event(event_data,event_id,expected_updated_at);
 if exists(select 1 from public.events e where e.id=saved_id and coalesce(e.end_date,e.start_date)<(now() at time zone 'Australia/Brisbane')::date) then
  raise exception 'Choose today or a future date before publishing.' using errcode='22023'; end if;
 update public.events set published=true where id=saved_id;
 return saved_id;
end;
$$;
revoke all on function public.publish_app_event(jsonb,uuid,timestamptz) from public,anon;
grant execute on function public.publish_app_event(jsonb,uuid,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
