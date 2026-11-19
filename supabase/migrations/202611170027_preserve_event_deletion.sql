begin;
-- Cancellation preserves the event for notification links. Permanent deletion
-- remains a separate, explicit admin action (including disposable test events).
create or replace function club_private.guard_cancelled_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='events' then
  if tg_op='DELETE' then return old; end if;
  if old.cancelled_at is not null then raise exception 'This event has been cancelled.' using errcode='22023'; end if;
  return new;
 end if;
 if new.status in ('pending','confirmed') and exists(select 1 from public.events where id=new.event_id and cancelled_at is not null) then
  raise exception 'This event has been cancelled.' using errcode='22023'; end if;
 return new;
end;
$$;
commit;
