-- Explicitly requested comparison event; not a production seed or real meetup.
-- Applied manually on 17 November 2026, after migration 008.
begin;
insert into public.events (
 id,title,start_date,place,kind,difficulty,distance,published,registration_mode
) values (
 '79e924f9-c834-4cb4-98ba-1d5f6e910ff8',
 '[TEST] Open registration hike', '2026-11-25',
 'Test event — no actual meetup','hike','easy','4 km',true,'open'
) on conflict(id) do nothing;
insert into club_private.event_meetups(event_id,time_label,meeting_point) values (
 '79e924f9-c834-4cb4-98ba-1d5f6e910ff8','8 am · test only',
 'https://www.google.com/maps/search/?api=1&query=Burleigh+Head+National+Park'
) on conflict(event_id) do nothing;
commit;
