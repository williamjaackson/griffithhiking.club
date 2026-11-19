begin;
create index chat_reads_channel_sequence on club_private.chat_reads(channel_id,last_seq);

-- Only public identity fields leave this helper. Announcement receipts are
-- admin-only in every response, including history, search and cached payloads.
create function club_private.chat_read_summary(m club_private.chat_messages) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when m.system or m.deleted_at is not null or not club_private.chat_access(m.channel_id)
   or ((select kind from club_private.chat_channels where id=m.channel_id)='announcements' and not club_private.is_officer())
 then null else (
   select jsonb_build_object('count',coalesce(max(total),0),'people',coalesce(jsonb_agg(person order by name,id),'[]'::jsonb))
   from (
     select p.id,p.name,count(*) over () total,club_private.chat_person(p.id) person
     from club_private.chat_reads r join public.members p on p.id=r.member_id
     where r.channel_id=m.channel_id and r.last_seq>=m.seq and p.id is distinct from m.author_id
     order by p.name,p.id limit 3
   ) readers
 ) end;
$$;
revoke all on function club_private.chat_read_summary(club_private.chat_messages) from public,anon,authenticated;

create or replace function club_private.chat_message_json(m club_private.chat_messages) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',m.id,'seq',m.seq,'author',club_private.chat_person(m.author_id),
 'body',case when m.deleted_at is null then m.body else '' end,'system',m.system,'createdAt',m.created_at,'editedAt',m.edited_at,'deleted',m.deleted_at is not null,
 'reply',case when m.deleted_at is null then (select jsonb_build_object('id',r.id,'author',club_private.chat_person(r.author_id),'body',case when r.deleted_at is null then left(r.body,240) else '' end,'deleted',r.deleted_at is not null) from club_private.chat_messages r where r.id=m.reply_to and r.channel_id=m.channel_id) else null end,
 'reads',club_private.chat_read_summary(m),
 'reactions',case when m.deleted_at is not null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',count,'mine',mine)) from (
 select r.emoji,count(*) count,bool_or(r.member_id=auth.uid()) mine from club_private.chat_reactions r where r.message_id=m.id group by r.emoji) reactions),'[]'::jsonb) end);
$$;

create or replace function public.chat_members(channel uuid,after_name text default null,after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c club_private.chat_channels;
begin
 if not club_private.chat_access(channel) then raise exception 'Chat unavailable.' using errcode='42501'; end if;
 select * into c from club_private.chat_channels where id=channel;
 if c.kind='announcements' and not club_private.is_officer() then raise exception 'Member list unavailable.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(person order by name,id) from (
 select m.id,m.name,club_private.chat_person(m.id) person from public.members m where club_private.chat_active(m.id)
 and (c.kind='announcements' or (c.kind='event' and club_private.chat_event_member(c.event_id,m.id)) or (c.kind='dm' and m.id in(c.member_a,c.member_b)))
 and (after_name is null or (m.name,m.id)>(after_name,after_id)) order by m.name,m.id limit 50) x),'[]'::jsonb);
end;
$$;

commit;
