-- Keep public links clean at the database boundary, including direct imports.
-- Source URLs stay in event_sources, alongside source identity.

create function public.strip_content_url_tracking(p_url text)
returns text language sql immutable strict set search_path = '' as $$
  with parts as (
    select btrim(p_url) as url, split_part(btrim(p_url),'#',1) as main_url
  ), parsed as (
    select *, strpos(main_url,'?') as query_offset from parts
  )
  select case when query_offset = 0 then url else
    left(main_url,query_offset-1)
    || coalesce('?' || (
      select string_agg(param,'&' order by position)
      from regexp_split_to_table(substr(main_url,query_offset+1),'&')
           with ordinality as parameters(param,position)
      where param <> '' and split_part(param,'=',1) !~* '^(fbclid$|gclid$|utm_|_branch_|dice_)'
    ),'')
    || substr(url,length(main_url)+1)
  end from parsed;
$$;

create function public.clean_content_links()
returns trigger language plpgsql set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(new);
  col text;
  clean_website text;
  clean_ticket text;
begin
  foreach col in array array['website','ticket_url','source_url','booking_url','sample_url'] loop
    if row_data ? col and jsonb_typeof(row_data->col) = 'string' then
      row_data := row_data || jsonb_build_object(col,public.strip_content_url_tracking(row_data->>col));
    end if;
  end loop;

  clean_website := row_data->>'website';
  clean_ticket := row_data->>'ticket_url';
  if tg_table_name='events' and (public.listing_source_kind(clean_website)='ticketing'
    or public.url_host(clean_website) in ('shotgun.live','dice.fm','helloasso.com','yurplan.com','weezevent.com','weez.li')) then
    if nullif(clean_ticket,'') is null or public.listing_source_kind(clean_ticket) in ('listing','booking') then
      row_data := row_data || jsonb_build_object('ticket_url',clean_website);
    elsif clean_ticket is distinct from clean_website then
      row_data := row_data || jsonb_build_object('enrichment_status',
        coalesce(nullif(row_data->'enrichment_status','null'::jsonb),'{}'::jsonb)
        || jsonb_build_object('alternate_ticket_url',clean_website));
    end if;
    row_data := row_data || '{"website":null}'::jsonb;
  end if;
  new := jsonb_populate_record(new,row_data);
  return new;
end;
$$;

create trigger a1_clean_content_links before insert or update of website,ticket_url
on public.events for each row execute function public.clean_content_links();

create trigger a1_clean_content_links before insert or update of source_url
on public.event_sources for each row execute function public.clean_content_links();

create trigger a1_clean_content_links before insert or update of website,booking_url
on public.venues for each row execute function public.clean_content_links();

create trigger a1_clean_content_links before insert or update of website
on public.organizations for each row execute function public.clean_content_links();

create trigger a1_clean_content_links before insert or update of website,sample_url
on public.marketplace_brands for each row execute function public.clean_content_links();

create function public.chain_homepage_requires_property(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(public.url_path(p_url) = '/' and exists (
    select 1 from unnest(array['hilton.com','wyndhamhotels.com','marriott.com',
      'hyatt.com','ihg.com','accor.com']) as chains(host)
    where public.url_host(p_url)=chains.host or public.url_host(p_url) like '%.'||chains.host
  ),false);
$$;

-- Compute flags from the current links without rewriting historical rows.
create view public.admin_content_property_page_issues with (security_invoker = true) as
select 'venue'::text as entity_type,id from public.venues
where public.chain_homepage_requires_property(website)
union all select 'organization',id from public.organizations
where public.chain_homepage_requires_property(website)
union all select 'brand',id from public.marketplace_brands
where public.chain_homepage_requires_property(website);
revoke all on public.admin_content_property_page_issues from public,anon,authenticated;
grant select on public.admin_content_property_page_issues to service_role;

create table public.content_link_checks (
  entity_type text not null,
  entity_id uuid not null,
  field text not null,
  input_url text not null,
  link_status text not null check (link_status in ('ok','redirected','gone_404','dns_dead','ssl_error',
    'blocked_403_429','blocked_access','blocked_robots','timeout','unknown','unsafe')),
  last_checked_at timestamptz not null default now(),
  final_url text,
  suspicious boolean not null default false,
  primary key(entity_type,entity_id,field)
);
alter table public.content_link_checks enable row level security;
create index content_link_blocked_host_idx
  on public.content_link_checks (public.url_host(input_url),last_checked_at)
  where link_status='blocked_403_429';
revoke all on public.content_link_checks from public,anon,authenticated;
grant select,insert,update on public.content_link_checks to service_role;
create policy content_link_checks_service on public.content_link_checks
  for all to service_role using (true) with check (true);

create view public.content_link_targets with (security_invoker=true) as
select l.entity_type,l.entity_id,l.field,public.strip_content_url_tracking(l.url) as url
from (
  select 'event'::text as entity_type,e.id as entity_id,v.field,v.url
  from public.events e
  cross join lateral (values ('website',e.website),('ticket_url',e.ticket_url)) v(field,url)
  where e.status='active' and e.is_public and e.safety_gated is not true and e.duplicate_of_id is null
    and e.review_status is distinct from 'archived'
  union all
  select 'event_source',s.id,'source_url',s.source_url
  from public.event_sources s join public.events e on e.id=s.event_id
  where e.status='active' and e.is_public and e.safety_gated is not true and e.duplicate_of_id is null
    and e.review_status is distinct from 'archived'
  union all
  select 'venue',v.id,'website',v.website from public.venues v
  where v.review_status='approved' and v.closed_at is null and v.duplicate_of_id is null and v.safety_gated is not true
  union all
  select 'organization',o.id,'website',o.website from public.organizations o
  where o.status='active' and o.duplicate_of_id is null and o.safety_gated is not true
  union all
  select 'brand',b.id,'website',b.website from public.marketplace_brands b
  left join public.organizations o on o.id=b.organization_id
  where b.publication_status='published' and o.safety_gated is not true
) l where length(btrim(l.url)) between 1 and 2048;

create view public.content_link_checks_due with (security_invoker=true) as
select t.*,l.last_checked_at
from public.content_link_targets t
left join public.content_link_checks l
  on l.entity_type=t.entity_type and l.entity_id=t.entity_id and l.field=t.field and l.input_url=t.url
where (l.last_checked_at is null
  or (l.last_checked_at <= now() - interval '7 days'
    and l.link_status not in ('blocked_403_429','blocked_access','blocked_robots','unsafe')
    and not (public.url_host(t.url) in ('bit.ly','tinyurl.com','t.co') and l.link_status='redirected')))
  and not exists (
    select 1 from public.content_link_checks blocked
    where blocked.link_status='blocked_403_429'
      and blocked.last_checked_at > now() - interval '7 days'
      and public.url_host(blocked.input_url)=public.url_host(t.url)
  );

revoke all on public.content_link_targets,public.content_link_checks_due from public,anon,authenticated;
grant select on public.content_link_targets,public.content_link_checks_due to service_role;

-- Apply a previously recorded short-link result only when its source is current.
-- This is separately callable after reviewing a dry-run report.
create function public.apply_short_event_link(p_event_id uuid,p_field text,p_apply boolean default false)
returns boolean language plpgsql set search_path = '' as $$
begin
  if p_apply is distinct from true then return false; end if;

  update public.events e
  set website=case when p_field='website' then c.final_url else e.website end,
      ticket_url=case when p_field='ticket_url' then c.final_url else e.ticket_url end
  from public.content_link_checks c
  where e.id=p_event_id and e.safety_gated is not true and e.status='active' and e.is_public
    and e.duplicate_of_id is null and e.review_status is distinct from 'archived'
    and p_field in ('website','ticket_url')
    and (c.entity_type,c.entity_id,c.field)=('event',e.id,p_field)
    and c.link_status='redirected' and not c.suspicious
    and public.url_host(c.input_url) in ('bit.ly','tinyurl.com','t.co')
    and c.final_url ~* '^https?://' and public.url_host(c.final_url) not in ('bit.ly','tinyurl.com','t.co')
    and public.strip_content_url_tracking(case when p_field='website' then e.website else e.ticket_url end)=c.input_url;
  return found;
end;
$$;
revoke all on function public.apply_short_event_link(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.apply_short_event_link(uuid,text,boolean) to service_role;

create function public.record_content_link_check(
  p_entity_type text,p_entity_id uuid,p_field text,p_input_url text,
  p_link_status text,p_final_url text,p_suspicious boolean,p_apply_redirect boolean default false
) returns void language plpgsql set search_path = '' as $$
begin
  insert into public.content_link_checks
    (entity_type,entity_id,field,input_url,link_status,final_url,suspicious)
  select t.entity_type,t.entity_id,t.field,t.url,p_link_status,
         public.strip_content_url_tracking(p_final_url),p_suspicious
  from public.content_link_targets t
  where (t.entity_type,t.entity_id,t.field,t.url)=(p_entity_type,p_entity_id,p_field,p_input_url)
  on conflict (entity_type,entity_id,field) do update set input_url=excluded.input_url,
    link_status=excluded.link_status,final_url=excluded.final_url,suspicious=excluded.suspicious,
    last_checked_at=excluded.last_checked_at;

  if found and p_entity_type='event' and p_apply_redirect is true then
    perform public.apply_short_event_link(p_entity_id,p_field,p_apply_redirect);
  end if;
end;
$$;
revoke all on function public.record_content_link_check(text,uuid,text,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.record_content_link_check(text,uuid,text,text,text,text,boolean,boolean) to service_role;

create function public.admin_content_link_status(p_status text default null)
returns table (entity_type text,entity_id uuid,field text,link_status text,final_url text,last_checked_at timestamptz,suspicious boolean)
language sql stable security definer set search_path = '' as $$
  select entries.*
  from (
    select l.entity_type,l.entity_id,l.field,l.link_status,l.final_url,l.last_checked_at,l.suspicious
    from public.content_link_checks l join public.content_link_targets t
      on (t.entity_type,t.entity_id,t.field,t.url)=(l.entity_type,l.entity_id,l.field,l.input_url)
    union all
    select p.entity_type,p.id,'website','needs_property_page',null,null,false
    from public.admin_content_property_page_issues p
    join public.content_link_targets t on t.entity_type=p.entity_type and t.entity_id=p.id and t.field='website'
  ) entries
  where (select public.has_role_jwt('admin'::public.app_role))
    and (p_status is null or entries.link_status=p_status or (p_status='suspicious' and entries.suspicious))
  order by entries.suspicious desc,entries.last_checked_at desc nulls last,entries.entity_id
  limit 200;
$$;
revoke all on function public.admin_content_link_status(text) from public,anon;
grant execute on function public.admin_content_link_status(text) to authenticated;
