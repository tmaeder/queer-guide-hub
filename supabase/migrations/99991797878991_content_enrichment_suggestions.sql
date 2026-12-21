create table public.content_enrichment_suggestions (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('venues','organizations')),
  record_id uuid not null,
  field text not null check (field in ('address','city_id','email','phone','social')),
  value jsonb not null check (octet_length(value::text)<=768),
  website text not null,
  source_url text not null check (octet_length(source_url)<=1024 and source_url ~* '^https?://[a-z0-9.-]+([/?#]|$)'),
  method text not null check (method in ('json_ld','footer','mailto','tel','link')),
  confidence numeric not null check (confidence between 0 and 1),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','stale')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique(record_type,record_id,field,value,source_url,website)
);
alter table public.content_enrichment_suggestions enable row level security;
revoke all on public.content_enrichment_suggestions from public,anon,authenticated;
grant select on public.content_enrichment_suggestions to authenticated;
grant select,insert on public.content_enrichment_suggestions to service_role;
create policy content_enrichment_operator on public.content_enrichment_suggestions for all to service_role using (true) with check (true);
create policy content_enrichment_admin on public.content_enrichment_suggestions for select to authenticated
  using ((select public.has_role_jwt('admin'::public.app_role)) and (
    (record_type='venues' and exists(select 1 from public.venues v where v.id=record_id and v.safety_gated is not true))
    or (record_type='organizations' and exists(select 1 from public.organizations o where o.id=record_id and o.safety_gated is not true))
  ));

create table public.content_enrichment_checks (
  record_type text not null,
  record_id uuid not null,
  website text not null,
  status text not null check (status in ('checked','blocked','unavailable','unsafe')),
  checked_at timestamptz not null default now(),
  primary key(record_type,record_id)
);
alter table public.content_enrichment_checks enable row level security;
revoke all on public.content_enrichment_checks from public,anon,authenticated;
grant select,insert,update on public.content_enrichment_checks to service_role;
create policy content_enrichment_checks_operator on public.content_enrichment_checks for all to service_role using (true) with check (true);

create view public.content_enrichment_targets with (security_invoker=true) as
select candidate.*,
       public.chain_homepage_requires_property('https://'||public.url_host(candidate.website)) as property_only
from (
  select 'venues'::text as record_type,v.id as record_id,v.website,v.country_id
  from public.venues v where v.review_status='approved' and v.closed_at is null and v.duplicate_of_id is null
    and v.safety_gated is not true and (nullif(btrim(v.address),'') is null or v.city_id is null
      or nullif(btrim(v.email),'') is null or nullif(btrim(v.phone),'') is null or v.social_links is null or v.social_links='{}')
  union all
  select 'organizations',o.id,o.website,o.country_id
  from public.organizations o where o.status='active' and o.duplicate_of_id is null and o.safety_gated is not true
    and (nullif(btrim(o.address),'') is null or o.city_id is null or nullif(btrim(o.email),'') is null
      or nullif(btrim(o.phone),'') is null or o.social is null or o.social='{}')
) candidate
where length(btrim(candidate.website)) between 1 and 1024
  and public.listing_source_kind(candidate.website) is null
  and public.url_host(candidate.website) !~ '(^|\.)(bit\.ly|t\.co|tinyurl\.com|shotgun\.live|dice\.fm|helloasso\.com|yurplan\.com|weezevent\.com|weez\.li)$'
  and not public.chain_homepage_requires_property(candidate.website)
  and not exists (
    select 1 from public.content_link_checks links
    where links.entity_id=candidate.record_id and links.field='website'
      and links.input_url=public.strip_content_url_tracking(candidate.website)
      and (links.suspicious or links.link_status in ('blocked_403_429','blocked_access','blocked_robots','unsafe'))
  );

create view public.content_enrichment_due with (security_invoker=true) as
select t.*,c.checked_at from public.content_enrichment_targets t
left join public.content_enrichment_checks c
  on c.record_type=t.record_type and c.record_id=t.record_id and c.website=t.website
where c.checked_at is null or (c.status not in ('blocked','unsafe') and c.checked_at<now()-interval '30 days');
revoke all on public.content_enrichment_targets,public.content_enrichment_due from public,anon,authenticated;
grant select on public.content_enrichment_targets,public.content_enrichment_due to service_role;

create function public.record_website_enrichment(
  p_record_type text,p_record_id uuid,p_website text,p_status text,p_items jsonb
)
returns integer language plpgsql set search_path='' as $$
declare
  target public.content_enrichment_targets%rowtype;
  suggested record;
  city uuid;
  stored_value jsonb;
  stored_field text;
  added integer:=0;
  inserted integer;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>100 then
    raise exception 'Expected up to 100 suggestions';
  end if;
  if p_record_type not in ('venues','organizations') then return 0; end if;
  execute format('select 1 from public.%I where id=$1 for share',p_record_type) using p_record_id;
  select * into target from public.content_enrichment_targets where record_type=p_record_type
    and record_id=p_record_id and website=p_website;
  if not found then return 0; end if;

  for suggested in select * from jsonb_to_recordset(p_items)
      as item(field text,value jsonb,source_url text,method text,confidence numeric) loop
    continue when suggested.source_url !~* '^https?://[a-z0-9.-]+([/?#]|$)'
      or regexp_replace(public.url_host(suggested.source_url),'^www\.','') is distinct from regexp_replace(public.url_host(p_website),'^www\.','')
      or octet_length(suggested.source_url)>1024 or octet_length(suggested.value::text)>768;
    stored_field := suggested.field;
    stored_value := suggested.value;
    if stored_field='city' then
      select (array_agg(c.id))[1] into city
      from public.cities c join public.countries k on c.country_id=k.id
      where c.geonames_id is not null and c.duplicate_of_id is null
      and (target.country_id=c.country_id or (target.country_id is null and
        lower(suggested.value->>'country') in (lower(k.name),lower(k.code))))
      and (lower(suggested.value->>'city') in (lower(c.name),lower(c.name_en))
        or exists(select 1 from public.city_aliases a where a.city_id=c.id and lower(a.alias)=lower(suggested.value->>'city')))
      having count(*)=1;
      continue when city is null;
      stored_field := 'city_id';
      stored_value := to_jsonb(city);
    end if;

    insert into public.content_enrichment_suggestions(record_type,record_id,field,value,website,source_url,method,confidence)
    values (p_record_type,p_record_id,stored_field,stored_value,p_website,public.strip_content_url_tracking(suggested.source_url),suggested.method,suggested.confidence)
    on conflict(record_type,record_id,field,value,source_url,website) do nothing;
    get diagnostics inserted = row_count;
    added := added + inserted;
  end loop;

  insert into public.content_enrichment_checks(record_type,record_id,website,status)
  values (p_record_type,p_record_id,p_website,p_status)
  on conflict(record_type,record_id) do update set website=excluded.website,status=excluded.status,checked_at=now();
  return added;
end;
$$;
revoke all on function public.record_website_enrichment(text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_website_enrichment(text,uuid,text,text,jsonb) to service_role;

create function public.decide_content_enrichment(p_ids uuid[],p_accept boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  r public.content_enrichment_suggestions%rowtype;
  entity record;
  changed integer;
  resolved_status text;
  social_column text;
  accepted integer:=0;
  rejected integer:=0;
  stale integer:=0;
begin
  if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
    raise exception 'Admin required' using errcode='42501';
  end if;
  if coalesce(cardinality(p_ids),0)>100 then raise exception 'At most 100 suggestions can be reviewed at once'; end if;
  for entity in select distinct s.record_type,s.record_id from public.content_enrichment_suggestions s
    where s.id=any(p_ids) and s.status='pending' order by s.record_type,s.record_id loop
    execute format('select 1 from public.%I where id=$1 for update',entity.record_type) using entity.record_id;
  end loop;
  for r in select * from public.content_enrichment_suggestions s
    where s.id=any(p_ids) and s.status='pending' order by s.record_type,s.record_id,s.id for update loop
    if p_accept is not true then
      resolved_status := 'rejected';
    else
      changed := 0;
      if exists (select 1 from public.content_enrichment_targets t where (t.record_type,t.record_id)=(r.record_type,r.record_id)
        and t.website=r.website) then
        if r.field in ('address','email','phone') and jsonb_typeof(r.value)='string' then
          if nullif(btrim(r.value#>>'{}'),'') is not null then
            execute format('update public.%I set %I=$1 where id=$2 and safety_gated is not true and nullif(btrim(%I),'''') is null',
              r.record_type,r.field,r.field) using r.value#>>'{}',r.record_id;
            get diagnostics changed=row_count;
          end if;
        elsif r.field='city_id' and pg_input_is_valid(r.value#>>'{}','uuid') then
          execute format('update public.%I t set city_id=c.id,country_id=c.country_id from public.cities c
            where t.id=$1 and t.safety_gated is not true and t.city_id is null and c.id=$2 and c.geonames_id is not null
              and c.duplicate_of_id is null and (t.country_id is null or t.country_id=c.country_id)',r.record_type)
            using r.record_id,(r.value#>>'{}')::uuid;
          get diagnostics changed=row_count;
        elsif r.field='social' and (r.value->>'platform') in
          ('facebook','instagram','x','linkedin','youtube','tiktok','telegram','bluesky','mastodon')
          and r.value->>'url' ~* '^https?://[a-z0-9.-]+([/?#]|$)' then
          social_column := case when r.record_type='venues' then 'social_links' else 'social' end;
          execute format('update public.%1$I set %2$I=coalesce(%2$I,''{}''::jsonb)||jsonb_build_object($2,$3)
            where id=$1 and safety_gated is not true and (%2$I is null or (jsonb_typeof(%2$I)=''object'' and not (%2$I ? $2)))',
            r.record_type,social_column) using r.record_id,r.value->>'platform',r.value->>'url';
          get diagnostics changed=row_count;
        end if;
      end if;
      resolved_status := case when changed=1 then 'accepted' else 'stale' end;
    end if;

    update public.content_enrichment_suggestions set status=resolved_status,decided_at=now() where id=r.id;
    accepted:=accepted+(resolved_status='accepted')::int;
    rejected:=rejected+(resolved_status='rejected')::int;
    stale:=stale+(resolved_status='stale')::int;
  end loop;
  return jsonb_build_object('accepted',accepted,'rejected',rejected,'stale',stale);
end;
$$;
revoke all on function public.decide_content_enrichment(uuid[],boolean) from public,anon;
grant execute on function public.decide_content_enrichment(uuid[],boolean) to authenticated;

create function api_private.withhold_gated_website_enrichment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.content_enrichment_suggestions
  set status='stale',value=to_jsonb('withheld-'||id),decided_at=now()
  where record_type=tg_table_name and record_id=new.id and field in ('address','email','phone');
  return new;
end;
$$;
revoke all on function api_private.withhold_gated_website_enrichment() from public,anon,authenticated;
create trigger withhold_gated_venue_enrichment after update of safety_gated on public.venues
for each row when (new.safety_gated is true and old.safety_gated is distinct from new.safety_gated)
execute function api_private.withhold_gated_website_enrichment();
create trigger withhold_gated_organization_enrichment after update of safety_gated on public.organizations
for each row when (new.safety_gated is true and old.safety_gated is distinct from new.safety_gated)
execute function api_private.withhold_gated_website_enrichment();
