begin;

-- A narrow read-only directory: managers do not gain access to member contacts.
create function public.member_directory(search_query text default '',page_offset integer default 0,page_size integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
 if club_private.member_role() not in ('admin','manager') then
   raise exception 'Admin or manager access required.' using errcode='42501'; end if;
 if page_offset is null or page_offset<0 or page_size is null or page_size not between 1 and 50 then
   raise exception 'Invalid page.' using errcode='22023'; end if;
 if length(coalesce(search_query,''))>120 then raise exception 'Search is too long.' using errcode='22023'; end if;
 with matches as materialized (
   select m.* from public.members m
   where position(lower(btrim(coalesce(search_query,''))) in lower(m.name))>0
 ), page as (
   select m.id,m.name,public.avatar_seed(m) as avatar_seed,
     case when o.user_id is not null then 'admin' else coalesce(r.role,'default') end as role
   from public.members m
   left join club_private.officers o on o.user_id=m.id
   left join club_private.member_roles r on r.member_id=m.id
   where m.id in (select matched.id from matches matched)
   order by lower(m.name),m.id limit page_size offset page_offset
 )
 select jsonb_build_object(
   'total_count',(select count(*) from public.members),
   'matching_count',(select count(*) from matches),
   'members',coalesce((select jsonb_agg(to_jsonb(p) order by lower(p.name),p.id) from page p),'[]'::jsonb)
 ) into result;
 return result;
end;
$$;
revoke all on function public.member_directory(text,integer,integer) from public,anon;
grant execute on function public.member_directory(text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
