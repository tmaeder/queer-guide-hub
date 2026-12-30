-- Keep original traffic recoverable as loads + excluded. No client identifiers.
alter table umami.server_page_loads
  add column if not exists excluded bigint not null default 0,
  add column if not exists chrome_loads bigint not null default 0;

-- Dec 30 crawl predates page/source counters. Minute aggregates cannot identify
-- individual requests. Reserve one load per busy minute and cap removal at 1/s.
update umami.server_page_loads
set excluded = least(60, loads - 1), loads = loads - least(60, loads - 1)
where bucket >= '2026-12-30 00:47+00' and bucket < '2026-12-30 06:18+00'
  and country = 'SG' and device = 'desktop' and loads >= 10 and excluded = 0;

create or replace function public.record_server_page_load(
  p_device text, p_country text default null, p_page text default null,
  p_source text default null, p_browser text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := date_trunc('minute', now());
  candidate boolean := coalesce(p_country = 'SG' and p_device = 'desktop' and p_browser = 'Chrome', false);
  current_count bigint;
begin
  insert into umami.server_page_loads (bucket, device, country, chrome_loads)
  values (stamp, p_device,
    case when p_country is null then '' when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end,
    candidate::int)
  on conflict (bucket, device, country) do update
    set loads = umami.server_page_loads.loads + 1,
        chrome_loads = umami.server_page_loads.chrome_loads + excluded.chrome_loads
  returning chrome_loads into current_count;

  -- Require three consecutive completed minutes near 1 Hz. Keep first two
  -- loads in each minute and recheck cadence each minute.
  if candidate and current_count between 3 and 62 then
    if (select count(*) from umami.server_page_loads
        where bucket >= stamp - interval '3 minutes' and bucket < stamp
          and country = 'SG' and device = 'desktop' and chrome_loads between 55 and 65) = 3 then
      update umami.server_page_loads set loads = loads - 1, excluded = excluded + 1
      where bucket = stamp and country = 'SG' and device = 'desktop';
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
