-- Empty country preserves pre-rollout counts, including older Pages writers.
alter table umami.server_page_loads add column if not exists country text not null default '';
alter table umami.server_page_loads drop constraint server_page_loads_pkey,
  add primary key (bucket, device, country);

drop function if exists public.record_server_page_load(text);
create or replace function public.record_server_page_load(p_device text, p_country text default null)
returns void language sql security definer set search_path = '' as $$
  insert into umami.server_page_loads (bucket, device, country)
  values (date_trunc('minute', now()), p_device,
    case when p_country is null then '' when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end)
  on conflict (bucket, device, country) do update set loads = umami.server_page_loads.loads + 1;
$$;
revoke all on function public.record_server_page_load(text,text) from public, anon, authenticated;
grant execute on function public.record_server_page_load(text,text) to service_role;

-- Use exactly the same filtered rows for the headline and country list.
do $$
declare
  definition text := pg_get_functiondef('public.umami_dashboard_stats(integer,text,text)'::regprocedure);
  old_total text := $old$'serverPageLoads', (select coalesce(sum(loads), 0) from umami.server_page_loads
      where bucket >= date_trunc('minute', v_start) and bucket <= now()
      and (p_device is null or device = p_device))$old$;
  new_total text := $new$'serverPageLoads', server_total,
    'serverCountries', server_countries$new$;
  aggregation text := $agg$
  with grouped as (
    select case when s.country = '' then 'Not collected' else coalesce(c.name, 'Unknown') end as country,
           c.latitude, c.longitude, sum(s.loads) as hits
    from umami.server_page_loads s left join public.countries c on c.code = s.country
    where s.bucket >= date_trunc('minute', v_start) and s.bucket <= now()
      and (p_device is null or s.device = p_device)
    group by 1,2,3
  ), ranked as (
    select *, round(100.0 * hits / sum(hits) over ()) as share from grouped
  )
  select coalesce(sum(hits), 0), coalesce(jsonb_agg(jsonb_build_object(
    'country', country, 'latitude', latitude, 'longitude', longitude,
    'count', hits, 'percentage', share
  ) order by hits desc, country), '[]'::jsonb)
  into server_total, server_countries from ranked;

  RETURN result ||$agg$;
begin
  if strpos(definition, 'serverCountries') > 0 then return; end if;
  if strpos(definition, old_total) = 0 or strpos(definition, 'RETURN result ||') = 0 then
    raise exception 'Unexpected server analytics definition';
  end if;
  definition := replace(definition, 'DECLARE', 'DECLARE server_total bigint; server_countries jsonb;');
  definition := replace(definition, old_total, new_total);
  execute replace(definition, 'RETURN result ||', aggregation);
end;
$$;
notify pgrst, 'reload schema';
