begin;
drop function public.chat_members(uuid,text,uuid);
create function public.chat_members(channel uuid,after_name text default null,after_id uuid default null,search_query text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c club_private.chat_channels;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select * into c from club_private.chat_channels where id=channel;
 if c.kind='announcements' and not club_private.is_officer() then raise exception 'Member list unavailable.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (
 select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_active(m.id)
 and (c.kind='announcements' or (c.kind='event' and club_private.chat_event_member(c.event_id,m.id)) or (c.kind='dm' and m.id in(c.member_a,c.member_b)))
 and (coalesce(btrim(search_query),'')='' or position(lower(left(btrim(search_query),120)) in lower(m.name))>0)
 and (after_name is null or (m.name,m.id)>(after_name,after_id)) order by m.name,m.id limit 50) x),'[]'::jsonb);
end;
$$;

revoke all on function public.chat_members(uuid,text,uuid,text) from public,anon;
grant execute on function public.chat_members(uuid,text,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
