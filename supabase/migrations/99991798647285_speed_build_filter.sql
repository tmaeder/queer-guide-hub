set lock_timeout = '1s';
set statement_timeout = '15s';

-- Same service-only boundary as umami_dashboard_stats: umami-dashboard verifies
-- administrator access before calling. No visitor identifiers leave this RPC.
create or replace function public.web_performance_summary(p_days integer, p_build text)
returns jsonb language sql stable security definer set search_path = '' as $function$
  with recent as materialized (
    select e.event_id, e.event_name
    from umami.website_event e
    where e.website_id = (select w.website_id from umami.website w where w.name='Queer Guide' limit 1)
      and e.created_at >= now() - make_interval(days => greatest(1,least(coalesce(p_days,7),30)))
      and e.event_name in ('web_vital','image_timing','image_failure')
      and (p_build is null or exists (
        select 1 from umami.event_data b
        where b.event_id=e.event_id and b.event_key='build' and b.event_string_value=p_build
      ))
    order by e.created_at desc
    limit 100000
  ), fields as (
    select r.event_id, r.event_name,
      max(coalesce(d.event_string_value,d.event_numeric_value::text)) filter(where d.event_key='metric') as metric,
      max(coalesce(d.event_string_value,d.event_numeric_value::text)) filter(where d.event_key in ('value','ms')) as value,
      max(d.event_string_value) filter(where d.event_key='route') as route,
      max(d.event_string_value) filter(where d.event_key='device') as device,
      max(d.event_string_value) filter(where d.event_key='build') as build
    from recent r left join umami.event_data d on d.event_id=r.event_id
    group by r.event_id,r.event_name
  ), samples as (
    select case when event_name='image_timing' then 'Image load'
                when event_name='image_failure' then 'Image failures' else metric end as metric,
      left(coalesce(route,'unknown'),128) as route,
      case when device in ('mobile','tablet','desktop') then device else 'unknown' end as device,
      case when build ~ '^[0-9a-f]{7,40}$' then build else 'unknown' end as build,
      case when event_name<>'image_failure' and value ~ '^[0-9]{1,7}(\.[0-9]{1,4})?$' then value::numeric end as value
    from fields
  ), summary as (
    select metric,route,device,build,count(*) as samples,
      percentile_cont(0.75) within group(order by value) as p75
    from samples
    where metric='Image failures' or
      (metric in ('LCP','INP','TTFB','Image load') and value between 0 and 600000) or
      (metric='CLS' and value between 0 and 10)
    group by metric,route,device,build
    order by samples desc,metric,route,device,build
    limit 100
  )
  select jsonb_build_object(
    'days',greatest(1,least(coalesce(p_days,7),30)),
    'sampledEvents',(select count(*) from recent),
    'atLimit',(select count(*)>=100000 from recent),
    'rows',coalesce((select jsonb_agg(to_jsonb(s)) from summary s),'[]'::jsonb)
  );
$function$;
revoke all on function public.web_performance_summary(integer,text) from public,anon,authenticated;
grant execute on function public.web_performance_summary(integer,text) to service_role;

-- Keep existing callers and grants intact while sharing the aggregation.
create or replace function public.web_performance_summary(p_days integer default 7)
returns jsonb language sql stable security invoker set search_path = '' as $function$
  select public.web_performance_summary(p_days, null::text);
$function$;

reset statement_timeout;
reset lock_timeout;
