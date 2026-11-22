begin;

create schema if not exists club_private;
revoke all on schema club_private from public, anon, authenticated;
grant usage on schema club_private to authenticated;

create table public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  phone_verified_at timestamptz,
  number bigint generated always as identity unique,
  status text not null default 'active' check (status in ('pending','active','expired','revoked')),
  valid_until date,
  created_at timestamptz not null default now()
);
create table club_private.officers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 160),
  start_date date not null,
  end_date date check (end_date >= start_date),
  place text not null check (length(btrim(place)) between 2 and 200),
  detail text not null default '' check (length(detail) <= 500),
  description text not null default '' check (length(description) <= 10000),
  kind text not null check (kind in ('hike','trip','social')),
  difficulty text check (difficulty in ('easy','easy-moderate','moderate','moderate-hard','hard')),
  meeting_point text not null default '' check (length(meeting_point) <= 500),
  time_label text not null default '' check (length(time_label) <= 200),
  distance text not null default '' check (length(distance) <= 100),
  image_url text check (image_url is null or (length(image_url) <= 2048 and image_url ~ '^https://[^[:space:]]+$')),
  apply_url text check (apply_url is null or (length(apply_url) <= 2048 and apply_url ~ '^https://[^[:space:]]+$')),
  published boolean not null default false,
  updated_at timestamptz not null default now()
);
create index events_calendar on public.events (start_date) where published;

-- These records are populated by Supabase's verified Azure provider. Never use
-- editable raw_user_meta_data or a client-supplied email to authorize students.
create function club_private.student_identity() returns jsonb
language sql stable security definer set search_path = '' as $$
  select i.identity_data from auth.identities i
  where i.user_id = (select auth.uid()) and i.provider = 'azure'
    and i.identity_data->>'iss' = 'https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62/v2.0'
    and i.identity_data->'custom_claims'->>'tid' = '5a7cc8ab-a4dc-4f9b-bf60-66714049ad62'
    and i.identity_data->'custom_claims'->>'oid' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and lower(i.identity_data->>'preferred_username') ~ '^s[0-9]+@griffithuni\.edu\.au$'
  limit 1;
$$;
create function club_private.is_officer() returns boolean
language sql stable security definer set search_path = '' as $$
  select club_private.student_identity() is not null and exists (
    select 1 from club_private.officers where user_id = (select auth.uid())
  );
$$;

alter table public.members enable row level security;
alter table public.events enable row level security;
alter table club_private.officers enable row level security;
revoke all on public.members, public.events from anon, authenticated;
grant select on public.members to authenticated;
grant select on public.events to anon, authenticated;
grant insert, update, delete on public.events to authenticated;
create policy member_read on public.members for select to authenticated using (
  club_private.student_identity() is not null and (id = (select auth.uid()) or club_private.is_officer())
);
create policy published_events on public.events for select to anon, authenticated using (published);
create policy officer_events on public.events for all to authenticated
  using (club_private.is_officer()) with check (club_private.is_officer());

create function club_private.touch_event() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := clock_timestamp(); return new; end;
$$;
create trigger touch_event before update on public.events
for each row execute function club_private.touch_event();

create function public.app_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'eligible', club_private.student_identity() is not null,
    'suggested_name', nullif(btrim(club_private.student_identity()->>'full_name'), ''),
    'is_officer', club_private.is_officer(),
    'member', (select to_jsonb(m) from public.members m
      where m.id = (select auth.uid()) and club_private.student_identity() is not null)
  );
$$;

create function public.complete_onboarding(full_name text, phone_number text) returns void
language plpgsql security definer set search_path = '' as $$
declare identity jsonb; chosen_name text;
begin
  identity := club_private.student_identity();
  if identity is null then raise exception 'A Griffith student Microsoft account is required.' using errcode = '42501'; end if;
  chosen_name := coalesce(nullif(btrim(identity->>'full_name'), ''), nullif(btrim(full_name), ''));
  if chosen_name is null or length(chosen_name) not between 2 and 120 then
    raise exception 'Enter your full name (2–120 characters).' using errcode = '22023'; end if;
  if phone_number is null or phone_number !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a phone number with its country code.' using errcode = '22023'; end if;
  -- A repeated request must not reactivate revoked/expired membership or change
  -- an existing profile. Profile edits use their own explicit operation.
  insert into public.members (id, name, phone) values (auth.uid(), chosen_name, phone_number)
    on conflict (id) do nothing;
end;
$$;
create function public.update_my_profile(full_name text, phone_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if club_private.student_identity() is null then raise exception 'A Griffith student Microsoft account is required.' using errcode = '42501'; end if;
  if full_name is null or length(btrim(full_name)) not between 2 and 120 then
    raise exception 'Enter your full name (2–120 characters).' using errcode = '22023'; end if;
  if phone_number is null or phone_number !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a phone number with its country code.' using errcode = '22023'; end if;
  update public.members set name = btrim(full_name), phone = phone_number,
    phone_verified_at = case when phone = phone_number then phone_verified_at else null end
    where id = auth.uid();
  if not found then raise exception 'Complete onboarding first.' using errcode = '22023'; end if;
end;
$$;
create function public.set_membership(member_id uuid, new_status text, expires_on date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not club_private.is_officer() then raise exception 'Officer access required.' using errcode = '42501'; end if;
  if new_status is null or new_status not in ('pending','active','expired','revoked') then
    raise exception 'Invalid membership status.' using errcode = '22023'; end if;
  update public.members set status = new_status, valid_until = expires_on where id = member_id;
  if not found then raise exception 'Member not found.' using errcode = '22023'; end if;
end;
$$;
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on all functions in schema club_private from public, anon, authenticated;
grant execute on function club_private.student_identity(), club_private.is_officer() to authenticated;
revoke all on function public.app_account(), public.complete_onboarding(text,text),
 public.update_my_profile(text,text), public.set_membership(uuid,text,date), public.delete_my_account() from public, anon;
grant execute on function public.app_account(), public.complete_onboarding(text,text),
 public.update_my_profile(text,text), public.set_membership(uuid,text,date), public.delete_my_account() to authenticated;
commit;
