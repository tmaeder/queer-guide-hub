-- GitHub Actions job logs, UTC. Per-minute estimates from completed Lighthouse
-- navigation starts (+2s startup) and scheduled accessibility checks. Only
-- deduct up to observed volume on the matching device, once. Before 23:28
-- country was unavailable. Keep originals recoverable via loads + excluded.
with audits(run_id, started, device, counts) as (
  values
    (52633656165, '2026-12-29 23:11+00', 'desktop', array[2, 2, 2, 2, 2, 2, 2, 2, 3, 2]),
    (52633656165, '2026-12-29 23:08+00', 'mobile', array[2, 4, 2, 3, 2, 2, 3, 4, 2, 1, 2, 4, 2, 3]),
    (52638132154, '2026-12-29 23:45+00', 'desktop', array[1, 3, 1, 2, 2, 2, 2, 1, 2, 3, 2]),
    (52638132154, '2026-12-29 23:43+00', 'mobile', array[3, 3, 2, 2, 3, 2, 3, 4, 2, 2, 3, 3, 2, 2]),
    (52639850983, '2026-12-30 00:18+00', 'desktop', array[4, 2, 2, 2, 3, 2, 2, 3, 1]),
    (52639850983, '2026-12-30 00:16+00', 'mobile', array[1, 3, 3, 2, 3, 2, 2, 3, 3, 2, 2, 2, 3, 3, 2]),
    (52641573948, '2026-12-30 00:44+00', 'desktop', array[1, 3, 1, 1, 2, 2, 3, 2, 2, 2, 2]),
    (52641573948, '2026-12-30 00:43+00', 'mobile', array[2, 3, 3, 1, 3, 2, 2, 3, 3, 2, 2, 3, 3, 2, 1, 1]),
    (52649815296, '2026-12-30 01:01+00', 'desktop', array[1, 3, 2, 2, 2]),
    (52649815296, '2026-12-30 01:01+00', 'mobile', array[4, 2, 2, 3, 2, 2, 3, 4, 2, 2, 2, 4, 2, 2]),
    (52651316073, '2026-12-30 01:15+00', 'desktop', array[2, 3, 2, 2, 2, 2, 2, 3, 3]),
    (52651316073, '2026-12-30 01:15+00', 'mobile', array[2, 3, 2, 2, 4, 2, 2, 4, 2, 3, 1, 4, 3, 2]),
    (52654982151, '2026-12-30 01:30+00', 'desktop', array[1, 3, 1, 2, 1, 2, 2, 1, 2, 1, 2, 3]),
    (52654982151, '2026-12-30 01:30+00', 'mobile', array[2, 3, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 2, 1]),
    (52656805705, '2026-12-30 01:45+00', 'desktop', array[1, 3, 1, 1, 1, 2, 2, 2, 2, 2, 3, 1]),
    (52656805705, '2026-12-30 01:45+00', 'mobile', array[1, 3, 3, 1, 3, 2, 2, 3, 3, 2, 2, 1, 3, 2, 2, 2, 1]),
    (52658021864, '2026-12-30 02:02+00', 'desktop', array[4, 2, 2, 2, 3, 2, 3, 3]),
    (52658021864, '2026-12-30 02:02+00', 'mobile', array[2, 3, 2, 2, 2, 2, 2, 3, 3, 2, 2, 1, 3, 3, 2, 2]),
    (52661865958, '2026-12-30 02:20+00', 'desktop', array[3, 1, 2, 2, 2, 2, 2, 1, 3, 3]),
    (52661865958, '2026-12-30 02:20+00', 'mobile', array[3, 3, 2, 3, 3, 2, 2, 4, 1, 2, 2, 3, 3, 1, 2]),
    (52663948677, '2026-12-30 02:35+00', 'desktop', array[1, 3, 1, 2, 2, 3, 2, 2, 3, 2]),
    (52663948677, '2026-12-30 02:35+00', 'mobile', array[1, 3, 2, 3, 3, 2, 3, 3, 2, 2, 3, 3, 2, 3, 1]),
    (52665884997, '2026-12-30 02:50+00', 'desktop', array[1, 3, 1, 1, 2, 1, 2, 2, 2, 1, 3, 2]),
    (52665884997, '2026-12-30 02:50+00', 'mobile', array[1, 3, 3, 2, 3, 2, 2, 3, 3, 1, 2, 2, 3, 2, 3, 1]),
    (52670204318, '2026-12-30 03:22+00', 'desktop', array[2, 3, 2, 1, 3, 2, 2, 2, 2, 2]),
    (52670204318, '2026-12-30 03:21+00', 'mobile', array[2, 3, 2, 2, 3, 1, 2, 2, 3, 3, 2, 2, 3, 2, 3, 1]),
    (52673993582, '2026-12-30 03:49+00', 'desktop', array[2, 3, 1, 2, 1, 4, 2, 2, 4]),
    (52673993582, '2026-12-30 03:49+00', 'mobile', array[2, 3, 2, 2, 2, 3, 2, 3, 3, 2, 3, 3, 3, 2, 1]),
    (52674627070, '2026-12-30 04:03+00', 'desktop', array[1, 3, 2, 2, 2, 2, 2, 3, 3, 1]),
    (52674627070, '2026-12-30 04:03+00', 'mobile', array[1, 3, 3, 2, 3, 2, 3, 4, 2, 3, 2, 4, 3, 1]),
    (52679182410, '2026-12-30 04:29+00', 'desktop', array[3, 2, 2, 2, 2, 2, 1, 1, 3, 3]),
    (52679182410, '2026-12-30 04:29+00', 'mobile', array[4, 3, 2, 3, 2, 2, 4, 3, 2, 2, 3, 3, 2, 1]),
    (52685142789, '2026-12-30 05:15+00', 'desktop', array[4, 2, 0, 2, 3, 2, 2, 2, 4]),
    (52685142789, '2026-12-30 05:15+00', 'mobile', array[2, 3, 2, 2, 3, 2, 1, 3, 3, 2, 2, 2, 3, 2, 2, 2]),
    (52691767470, '2026-12-30 06:05+00', 'desktop', array[1, 1, 2, 2, 1, 2, 0, 2, 1, 2, 1, 3, 3]),
    (52691767470, '2026-12-30 06:05+00', 'mobile', array[1, 3, 3, 2, 3, 2, 1, 4, 3, 2, 2, 3, 3, 3, 1]),
    (52692974547, '2026-12-30 06:20+00', 'desktop', array[3, 2, 1, 3, 1, 3, 1, 3, 3, 1]),
    (52692974547, '2026-12-30 06:20+00', 'mobile', array[3, 2, 2, 2, 2, 2, 2, 3, 3, 2, 2, 2, 2, 3, 1, 2, 1]),
    (52698399161, '2026-12-30 06:54+00', 'desktop', array[2, 2, 2, 2, 1, 2, 2, 1, 1, 4, 2]),
    (52698399161, '2026-12-30 06:54+00', 'mobile', array[2, 3, 3, 2, 3, 2, 3, 3, 3, 2, 2, 4, 1, 3]),
    (52702315724, '2026-12-30 07:22+00', 'desktop', array[2, 3, 1, 2, 2, 3]),
    (52702315724, '2026-12-30 07:22+00', 'mobile', array[2, 3, 3, 2, 3, 2]),
    (52696844705, '2026-12-30 06:43+00', 'desktop', array[12,33,37,16])
), minutes as (
  select started::timestamptz + (i-1)*interval '1 minute' bucket, device, hits
  from audits cross join lateral unnest(counts) with ordinality as c(hits,i)
)
update umami.server_page_loads s
set loads = greatest(0, s.loads-m.hits), excluded = least(s.loads,m.hits)
from (select bucket,device,sum(hits)::bigint hits from minutes group by 1,2) m
where s.bucket=m.bucket and s.device=m.device and s.excluded=0
  and s.country=case when s.bucket < '2026-12-29 23:28+00' then '' else 'US' end;

-- Run 52702315724 overlapped the launch of breakdowns. Match measured
-- direct Chrome loads by page and minute and remove from all dimensions.
alter table umami.server_load_breakdowns add column if not exists excluded bigint not null default 0;
with pages(minute_no,device,label,hits) as (
  values
    (28,'mobile','/news',1),(29,'mobile','/news',1),(29,'mobile','/about',3),
    (30,'mobile','/city/berlin',2),(31,'mobile','/city/berlin',1),
    (31,'mobile','/country/germany',1),(32,'mobile','/country/germany',2),
    (33,'mobile','/villages/chueca',3),(33,'mobile','/venues/le-mistral',1),
    (34,'mobile','/venues/le-mistral',2),(35,'mobile','/tags/consent',3),
    (29,'desktop','/travel',1),(29,'desktop','/news',2),
    (30,'desktop','/news',1),(30,'desktop','/about',2),(31,'desktop','/about',1)
), removed as (
  update umami.server_load_breakdowns b set loads=b.loads-p.hits, excluded=p.hits
  from pages p where b.bucket='2026-12-30 07:00+00'::timestamptz+p.minute_no*interval '1 minute'
    and b.device=p.device and b.metric='pages' and b.label=p.label and b.loads>=p.hits and b.excluded=0
  returning b.bucket,b.device,b.excluded
), totals as (
  select bucket,device,sum(excluded)::bigint hits from removed group by 1,2
), dimensions as (
  update umami.server_load_breakdowns b set loads=b.loads-t.hits, excluded=t.hits
  from totals t where b.bucket=t.bucket and b.device=t.device
    and (b.metric,b.label) in (('sources','Direct / unknown'),('browsers','Chrome'))
)
update umami.server_page_loads s set loads=s.loads-t.hits, excluded=t.hits
from totals t where s.bucket=t.bucket and s.device=t.device and s.country='US';

-- Skip empty labels when ranking top pages, sources and browsers.
do $$
declare
  definition text := pg_get_functiondef('umami.server_traffic(timestamptz,text)'::regprocedure);
begin
  execute replace(definition,'group by metric,label' || chr(10),'group by metric,label having sum(loads)>0' || chr(10));
end;
$$;

-- Count distinct active seconds to distinguish steady crawls from bursts.
alter table umami.server_page_loads add column if not exists active_seconds bit(60) not null default 0::bit(60);

create or replace function public.record_server_page_load(
  p_device text, p_country text default null, p_page text default null,
  p_source text default null, p_browser text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := date_trunc('minute', now());
  candidate boolean := coalesce(p_country ~ '^[A-Z]{2}$' and p_country <> 'XX' and p_device = 'desktop' and p_browser = 'Chrome', false);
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

  -- Require three consecutive completed minutes near 1 Hz. Keep first two
  -- loads in each minute and recheck cadence each minute.
  if candidate and current_count between 3 and 62 then
    if (select count(*) from umami.server_page_loads
        where bucket >= stamp - interval '3 minutes' and bucket < stamp
          and country = p_country and device = 'desktop' and chrome_loads between 55 and 65
          and bit_count(active_seconds) >= 48) = 3 then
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
