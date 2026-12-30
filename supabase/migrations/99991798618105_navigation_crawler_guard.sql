-- Only minutes that hit the original cap. Preserve the maximum observed
-- Singapore desktop background (3/min outside the crawl) in these minutes.
-- Original volume remains recoverable as loads + excluded.
update umami.server_page_loads
set excluded = excluded + loads - 3, loads = 3
where bucket >= '2026-12-30 00:47+00' and bucket < '2026-12-30 06:18+00'
  and country = 'SG' and device = 'desktop' and excluded = 60 and loads > 3;

create or replace function public.record_server_page_load(
  p_device text, p_country text default null, p_page text default null,
  p_source text default null, p_browser text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := date_trunc('minute', now());
  candidate boolean := coalesce(p_country ~ '^[A-Z]{2}$' and p_country <> 'XX' and p_device = 'desktop' and p_browser = 'Chrome'
    and p_source is distinct from 'Internal navigation', false);
  current_count bigint;
begin
  insert into umami.server_page_loads (bucket, device, country, chrome_loads, active_seconds)
  values (stamp, p_device,
    case when p_country is null then '' when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end,
    candidate::int, set_bit(0::bit(60), floor(extract(second from now()))::int, candidate::int))
  on conflict (bucket, device, country) do update
    set loads = umami.server_page_loads.loads + 1,
        active_seconds = umami.server_page_loads.active_seconds | excluded.active_seconds,
        chrome_loads = umami.server_page_loads.chrome_loads + excluded.chrome_loads
  returning chrome_loads into current_count;

  -- A crawler can temporarily exceed one request per second. Require three
  -- sustained minutes, two near 1 Hz. Allow one faster minute without
  -- dropping the guard. Preserve background traffic and SPA views.
  if candidate and current_count between 3 and 90 then
    if (select count(*) = 3 and count(*) filter (where chrome_loads <= 65) >= 2
        from umami.server_page_loads
        where bucket >= stamp - interval '3 minutes' and bucket < stamp
          and country = p_country and device = 'desktop' and chrome_loads between 55 and 90
          and bit_count(active_seconds) >= 48) then
      update umami.server_page_loads set loads = loads - 1, excluded = excluded + 1
      where bucket = stamp and country = p_country and device = 'desktop';
      return;
    end if;
  end if;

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
