-- Independent counters: no page/source pairs or links to country or visitor records.
create table if not exists umami.server_load_breakdowns (
  bucket timestamptz not null,
  device text not null,
  metric text not null check (metric in ('pages', 'sources', 'browsers')),
  label text not null,
  loads bigint not null default 1,
  primary key (bucket,device,metric,label)
);
alter table umami.server_load_breakdowns enable row level security;
revoke all on umami.server_load_breakdowns from public, anon, authenticated;

drop function if exists public.record_server_page_load(text,text);
create or replace function public.record_server_page_load(
  p_device text, p_country text default null, p_page text default null,
  p_source text default null, p_browser text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := date_trunc('minute', now());
begin
  insert into umami.server_page_loads (bucket, device, country)
  values (stamp, p_device,
    case when p_country is null then '' when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end)
  on conflict (bucket, device, country) do update set loads = umami.server_page_loads.loads + 1;

  -- Old deployments still send device and country only.
  if p_page is not null and p_source is not null and p_browser is not null then
    insert into umami.server_load_breakdowns (bucket,device,metric,label)
    values (stamp,p_device,'pages',left(p_page,240)),
           (stamp,p_device,'sources',left(p_source,253)),
           (stamp,p_device,'browsers',left(p_browser,32))
    on conflict (bucket,device,metric,label) do update set loads = umami.server_load_breakdowns.loads + 1;
  end if;
end;
$$;
revoke all on function public.record_server_page_load(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.record_server_page_load(text,text,text,text,text) to service_role;

create or replace function umami.server_traffic(p_start timestamptz, p_device text)
returns jsonb language sql stable set search_path = '' as $$
  with minutes as materialized (
    select bucket, device, sum(loads) hits from umami.server_page_loads
    where bucket between date_trunc('minute',p_start) and now()
      and (p_device is null or device=p_device)
    group by bucket,device
  ), totals as (
    select metric,label,sum(loads) hits from umami.server_load_breakdowns
    where bucket between date_trunc('minute',p_start) and now()
      and (p_device is null or device=p_device)
    group by metric,label
    union all
    select 'devices',device,sum(hits) from minutes group by device
  ), ranked as (
    select *,row_number() over (partition by metric order by hits desc,label) as pos from totals
  ), lists as (
    select metric,jsonb_agg(jsonb_build_object('label',label,'count',hits) order by pos)
      filter (where pos<=10) as items from ranked group by metric
  )
  select jsonb_build_object(
    'breakdownStart', (select min(bucket) from umami.server_load_breakdowns),
    'measured', (select coalesce(sum(hits),0) from totals where metric='pages'),
    'lastFive', (select coalesce(sum(hits),0) from minutes where bucket > date_trunc('minute',now())-interval '5 minutes'),
    'lastHour', (select coalesce(sum(hits),0) from minutes where bucket > date_trunc('minute',now())-interval '1 hour'),
    'daily', (select jsonb_object_agg(k,n) from (
      select to_char(bucket at time zone 'UTC','Mon FMDD') k,sum(hits) n from minutes group by 1
    ) d),
    'hourly', (select jsonb_object_agg(k,n) from (
      select to_char(bucket at time zone 'UTC','HH24:00') k,sum(hits) n from minutes group by 1
    ) h)
  ) || coalesce((select jsonb_object_agg(metric,items) from lists),'{}'::jsonb);
$$;
revoke all on function umami.server_traffic(timestamptz,text) from public,anon,authenticated;

-- Reuse the dashboard's exact public view set for consented referring hosts.
do $$
declare
  definition text := pg_get_functiondef('public.umami_dashboard_stats(integer,text,text)'::regprocedure);
  additions text := $fields$
    'serverTraffic', umami.server_traffic(v_start,p_device),
    'browserSources', (select coalesce(jsonb_agg(jsonb_build_object('label',label,'count',hits)
      order by hits desc,label),'[]'::jsonb) from (
        select case
          when coalesce(trim(referrer_domain),'')='' then 'Direct / unknown'
          when lower(referrer_domain) ~ '(^|[.])queer[.]guide$' then 'Internal'
          when lower(referrer_domain) ~ '^[a-z0-9.-]+[.][a-z]{2,}$' then lower(referrer_domain)
          else 'Other'
        end label, count(*) hits from ev group by 1 order by hits desc,label limit 10
      ) refs),
    'topPages',$fields$;
begin
  if strpos(definition, '''serverTraffic''')>0 then return; end if;
  if strpos(definition,'SELECT e.event_id, e.session_id, e.url_path, e.page_title,')=0 or
    strpos(definition,'''topPages'',')=0 then raise exception 'Unexpected dashboard definition'; end if;
  definition := replace(definition,'SELECT e.event_id, e.session_id, e.url_path, e.page_title,',
    'SELECT e.event_id, e.session_id, e.url_path, e.page_title, e.referrer_domain,');
  execute replace(definition,'''topPages'',',additions);
end;
$$;
notify pgrst,'reload schema';
