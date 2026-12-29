-- Read through canonical IDs. Never manufacture a CRM row just to browse a directory.
create or replace function public.crm_queue(
  p_query text default '', p_view text default 'all', p_stage text default 'all',
  p_page integer default 0, p_org uuid default null, p_member uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := public.crm_require_admin();
  q text := lower(btrim(left(coalesce(p_query,''),160)));
  today date := (now() at time zone 'UTC')::date;
  result jsonb;
begin
  with members as (
    select u.id, u.email, p.username, p.display_name, p.user_id is not null as has_profile
    from auth.users u left join public.profiles p on p.user_id = u.id
  ), businesses as (
    select id, name, slug, roles, claim_status from public.organizations where duplicate_of_id is null
  ), matches as (
    select r.id as relationship_id, coalesce(r.member_id,m.id) as member_id,
      coalesce(r.organization_id,o.id) as organization_id,
      coalesce(nullif(r.name,''), nullif(o.name,''),nullif(m.display_name,''),nullif(m.username,''),'Member') as name,
      o.name as organization_name, o.slug, o.roles, o.claim_status, m.email, m.has_profile,
      r.stage, r.owner_id, r.follow_up_on, r.next_step, r.updated_at,
      (r.follow_up_on <= today and r.stage <> 'closed') as due
    from public.crm_relationships r
    full join members m on m.id = r.member_id
    full join businesses o on o.id = r.organization_id
    where (p_org is null or coalesce(r.organization_id,o.id) = p_org)
      and (p_member is null or coalesce(r.member_id,m.id) = p_member)
      and (p_stage = 'all' or r.stage = p_stage)
      and (q = '' or strpos(lower(concat_ws(' ',r.name,r.next_step,o.name,o.slug,m.display_name,m.username,m.email)),q)>0
        or r.id in (select c.relationship_id from public.crm_contacts c
          where strpos(lower(concat_ws(' ',c.name,c.role,c.email)),q)>0)
        or r.id in (select a.relationship_id from public.crm_activity a
          where a.kind='note' and strpos(lower(a.body),q)>0)
        or r.id in (select l.relationship_id from public.crm_ticket_links l
          join public.contact_center_tickets t on t.id=l.ticket_id where t.number::text=ltrim(q,'#')))
  ), filtered as (
    select * from matches where case p_view
      when 'members' then member_id is not null
      when 'businesses' then organization_id is not null
      when 'due' then due
      when 'mine' then owner_id=actor and stage <> 'closed'
      when 'open' then stage <> 'closed'
      when 'tracked' then relationship_id is not null
      else true end
  ), page as (
    select * from filtered
    order by due desc nulls last, follow_up_on nulls last, updated_at desc nulls last,
      lower(name), relationship_id, member_id, organization_id
    limit 25 offset greatest(0,least(p_page,10000))*25
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by due desc nulls last,
      follow_up_on nulls last, updated_at desc nulls last, lower(name), relationship_id, member_id, organization_id) from page),'[]'::jsonb),
    'total',(select count(*) from filtered),
    'due',(select count(*) from matches where due)
  ) into result;
  return result;
end;
$$;
revoke all on function public.crm_queue(text,text,text,integer,uuid,uuid) from public,anon;
grant execute on function public.crm_queue(text,text,text,integer,uuid,uuid) to authenticated;
