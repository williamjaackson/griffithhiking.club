-- Explicitly requested app-test event. Applied manually to the hosted project
-- on 17 November 2026 (event date: 24 November). Not part of the production seed.
-- Officers can unpublish it after testing. No real meetup is scheduled.
insert into public.events (
  id, title, start_date, place, kind, difficulty, distance, published
) values (
  '570f2c65-5403-4a0a-bfbc-e02bbca73af8',
  '[TEST] App test hike',
  (now() at time zone 'Australia/Brisbane')::date + 7,
  'Test event — no actual meetup', 'hike', 'moderate', '8.6 km', true
) on conflict (id) do nothing;

-- Apply after migration 008. A test pin only; this is not a scheduled meetup.
update public.events set registration_mode='approval'
where id='570f2c65-5403-4a0a-bfbc-e02bbca73af8';
insert into club_private.event_meetups(event_id,time_label,meeting_point) values
('570f2c65-5403-4a0a-bfbc-e02bbca73af8','7 am · test only',
 'https://www.google.com/maps/search/?api=1&query=Mount+Maroon+car+park')
on conflict(event_id) do update set time_label=excluded.time_label,meeting_point=excluded.meeting_point;
