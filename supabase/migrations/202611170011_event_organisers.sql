begin;

create table club_private.event_organisers (
 event_id uuid primary key references public.events(id) on delete cascade,
 member_id uuid references public.members(id) on delete set null
);
alter table club_private.event_organisers enable row level security;
revoke all on club_private.event_organisers from public,anon,authenticated;

-- Admin-only search returns exactly the public-facing organiser identity.
create function public.organiser_options(search_query text default '')
returns table(id uuid,name text,avatar_seed text,role text)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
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

-- Preserve the current save/version-check logic and wrap it in the same transaction.
alter function public.save_app_event(jsonb,uuid,timestamptz) set schema club_private;
revoke all on function club_private.save_app_event(jsonb,uuid,timestamptz) from public,anon,authenticated;
create function public.save_app_event(event_data jsonb,event_id uuid default null,expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; chosen_organiser uuid; change_organiser boolean;
begin
 if not club_private.is_officer() then raise exception 'Admin access required.' using errcode='42501'; end if;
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

-- The return shape gains one narrow organiser object; existing columns remain unchanged.
drop function public.app_events(uuid,boolean);
create function public.app_events(event_id uuid default null, include_drafts boolean default false)
returns table (
 id uuid,title text,start_date date,end_date date,place text,detail text,description text,
 kind text,difficulty text,distance text,image_url text,apply_url text,published boolean,
 updated_at timestamptz,registration_mode text,registration_status text,
 meeting_point text,time_label text,details_unlocked boolean,organiser jsonb
)
language sql stable security definer set search_path = '' as $$
 with viewer as (select club_private.student_identity() is not null as student,
   club_private.is_officer() as officer, (select auth.uid()) as uid)
 select e.id,e.title,e.start_date,e.end_date,e.place,e.detail,e.description,e.kind,
   e.difficulty,e.distance,e.image_url,e.apply_url,e.published,e.updated_at,e.registration_mode,
   coalesce(r.status,'none'),
   case when (v.officer and include_drafts) or r.status='confirmed' then coalesce(m.meeting_point,'') else '' end,
   case when (v.officer and include_drafts) or r.status='confirmed' then coalesce(m.time_label,'') else '' end,
   coalesce((v.officer and include_drafts) or r.status='confirmed',false),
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
 where v.student and (e.published or (include_drafts and v.officer))
   and (app_events.event_id is null or e.id=app_events.event_id)
 order by e.start_date,e.id;
$$;

revoke all on function public.app_events(uuid,boolean) from public,anon;
grant execute on function public.app_events(uuid,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
