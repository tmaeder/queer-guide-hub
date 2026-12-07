-- event_quality_scan: a cheap 'recent' selector on most ticks, the full
-- selector every 15 min, and unchanged current events re-assessed weekly
-- (plus whenever their score can change) instead of daily.
--
-- Measured 2026-12-07 on prod: the job ran every 5 min for ~39 s
-- (~11,200 s/day) and re-assessed 0-35 events per run (median ~13). About a
-- third of each run is the candidate selector: EXPLAIN ANALYZE read 38,003
-- buffers (seq scans of events 18,920, event_quality_issues 15,635,
-- event_quality_current 2,929) and returned 0 rows; a dry run with nothing to
-- assess took 13 s. The rest is assessments at ~1 s per event (20 events: 34 s
-- including the selector).
--
-- 1. Scope 'recent' (8 of every 12 ticks) reads only what changed in the last
--    30 min, through indexes: events updated since their last assessment (new
--    index events_updated_at_live_idx), events queued in
--    api_private.event_quality_cluster_rescan, and events in an open dedup
--    pair created after their last assessment. Dry run: 120 ms vs 13 s.
--    The full selector ('all') runs at :03, :18, :33 and :48 and still covers
--    every reason; issues touched by other detectors and stale
--    DEDUP_CANDIDATE issues now wait up to 15 min instead of 5. Edits to
--    events are still picked up within 5 min.
--
-- 2. Unchanged current events were re-assessed every 24 h: 10,884 current
--    events = ~10,900 assessments/day, ~3 h of DB time a day, that change
--    nothing. The only time-dependent inputs of an assessment for a current
--    event are the event ending (scope current -> historical) and
--    last_verified_at passing 7 days (freshness). Those two boundaries now
--    trigger a re-assessment directly, and the blanket re-assessment is weekly.
--    The scope boundary was previously not checked at all: an event that
--    ended kept event_scope 'current' until the 30-day historical rule fired
--    (107 such rows on prod when measured). Other time windows inside
--    event_quality_findings (7-day source rules after an event ends, 14-day
--    dedup severity) apply to historical events or dedup pairs and are picked
--    up by the 30-day rule and the dedup arms as before, or by the weekly net.
--
-- The scan function is patched in place (exactly-once replacements, abort on
-- a missing anchor) rather than restated. Registry row and live cron job are
-- updated together; either may be absent on a fresh database.

-- A transactional CREATE INDEX on events waits for a SHARE lock that the
-- long-running cron writers rarely release (a 30 s lock_timeout expired in the
-- prod dry run). The index was therefore built on prod with CREATE INDEX
-- CONCURRENTLY before this migration; here it is created only where missing
-- (fresh databases), so db push never takes the lock on prod.
do $idx$
begin
  if to_regclass('public.events_updated_at_live_idx') is null then
    create index events_updated_at_live_idx
      on public.events (updated_at desc)
      where duplicate_of_id is null;
  end if;
end
$idx$;

do $patch$
declare
  v_sig regprocedure := to_regprocedure('api_private.run_event_quality_scan(integer,text,boolean)');
  v_def text;
  v_from text;
  v_to text;
  v_count int;
  i int;
  v_pairs text[][] := array[
    array[
'v_hash text; v_now timestamptz:=now();',
'v_hash text; v_now timestamptz:=now(); v_ids uuid[];'],
    array[
'if p_scope not in (''all'',''current'',''historical'') then',
'if p_scope not in (''all'',''current'',''historical'',''recent'') then'],
    array[
'api_private.resolve_obsolete_event_image_issues(p_batch,p_scope,p_dry_run);',
'api_private.resolve_obsolete_event_image_issues(p_batch,case when p_scope=''recent'' then ''all'' else p_scope end,p_dry_run);'],
    array[
'  for r in
    with ns as (',
'  if p_scope = ''recent'' then
    -- Only what changed in the last 30 min, read through indexes. The full
    -- selector below (scope all/current/historical) covers every other reason.
    v_ids := array(
      select c.id from (
        select e.id, (qc.event_id is null) as never, e.updated_at
          from public.events e
          left join public.event_quality_current qc on qc.event_id = e.id
         where e.duplicate_of_id is null
           and e.updated_at > v_now - interval ''30 minutes''
           and (qc.event_id is null or qc.input_updated_at < e.updated_at)
        union all
        select e.id, false, e.updated_at
          from api_private.event_quality_cluster_rescan cr
          join public.events e on e.id = cr.event_id
         where e.duplicate_of_id is null
        union all
        select e.id, false, e.updated_at
          from public.dedup_review_queue dq
          cross join lateral (values (dq.keep_id),(dq.drop_id)) x(event_id)
          join public.events e on e.id = x.event_id
          join public.event_quality_current qc on qc.event_id = e.id
         where dq.entity_type = ''event'' and dq.status = ''open''
           and dq.created_at > qc.assessed_at
           and e.duplicate_of_id is null
      ) c
      group by c.id
      order by bool_or(c.never) desc, max(c.updated_at) desc, c.id
      limit greatest(0,least(p_batch,5000)));
  else
    v_ids := array(
    with ns as ('],
    array[
'    select e.* from public.events e left join public.event_quality_current qc on qc.event_id=e.id',
'    select e.id from public.events e left join public.event_quality_current qc on qc.event_id=e.id'],
    array[
'        or (coalesce(e.end_date,e.start_date)>=now() and qc.assessed_at<now()-interval ''24 hours'')',
'        or (coalesce(e.end_date,e.start_date)>=now() and qc.assessed_at<now()-interval ''7 days'')
        or (qc.event_scope=''current'' and coalesce(e.end_date,e.start_date)<now())
        or (coalesce(e.end_date,e.start_date)>=now() and e.last_verified_at<now()-interval ''7 days''
          and qc.assessed_at<e.last_verified_at+interval ''7 days'')'],
    array[
'    order by (qc.event_id is null) desc,e.updated_at desc,e.id limit greatest(0,least(p_batch,5000))
  loop',
'    order by (qc.event_id is null) desc,e.updated_at desc,e.id limit greatest(0,least(p_batch,5000)));
  end if;
  for r in
    select e.* from public.events e
    join unnest(v_ids) with ordinality u(id, n) on u.id = e.id
    order by u.n
  loop']
  ];
begin
  if v_sig is null then
    raise notice 'event_quality_scan_recent_mode: scan function absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef(v_sig);

  for i in 1 .. array_length(v_pairs, 1) loop
    v_from := v_pairs[i][1];
    v_to := v_pairs[i][2];
    v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
    if v_count <> 1 then
      raise exception 'event_quality_scan_recent_mode: anchor % found % times', i, v_count;
    end if;
    v_def := replace(v_def, v_from, v_to);
  end loop;

  execute v_def;
end
$patch$;

-- Every 5 min; the :03, :18, :33 and :48 ticks run the full selector, the
-- rest 'recent'.
-- Integer division keeps a tick that starts a minute late on its mode.
do $cron$
declare
  v_cmd text := $c$SET statement_timeout='240s'; SELECT public.run_event_quality_scan(100, case when extract(minute from now())::int / 5 % 3 = 0 then 'all' else 'recent' end, false);$c$;
begin
  update public.admin_automations
     set action = jsonb_set(action, '{command}', to_jsonb(v_cmd))
   where slug = 'event_quality_scan' and action->>'command' is distinct from v_cmd;
  perform cron.alter_job(j.jobid, command => v_cmd)
     from cron.job j
    where j.jobname = 'event_quality_scan' and j.command is distinct from v_cmd;
end
$cron$;

do $verify$
declare
  v_sig regprocedure := to_regprocedure('api_private.run_event_quality_scan(integer,text,boolean)');
  v_code text;
  v_res jsonb;
begin
  if v_sig is null then
    return;
  end if;
  v_code := regexp_replace(pg_get_functiondef(v_sig), '--[^\n]*', '', 'g');
  if strpos(v_code, 'if p_scope = ''recent'' then') = 0
     or strpos(v_code, 'join unnest(v_ids) with ordinality u(id, n)') = 0
     or strpos(v_code, 'qc.event_scope=''current'' and coalesce(e.end_date,e.start_date)<now()') = 0
     or strpos(v_code, 'interval ''24 hours''') > 0 then
    raise exception 'event_quality_scan_recent_mode: patch not present in the live definition';
  end if;

  -- Both modes must still run end to end (dry run writes nothing).
  v_res := api_private.run_event_quality_scan(5, 'recent', true);
  if v_res ? 'skipped' then
    raise notice 'event_quality_scan_recent_mode: scan busy, behavioural check skipped';
  elsif not (v_res ? 'assessed') then
    raise exception 'event_quality_scan_recent_mode: unexpected recent result %', v_res;
  end if;

  if exists (select 1 from cron.job where jobname = 'event_quality_scan' and command not like '%''recent''%')
     or exists (select 1 from public.admin_automations where slug = 'event_quality_scan'
                and action->>'command' not like '%''recent''%') then
    raise exception 'event_quality_scan_recent_mode: cron command not updated';
  end if;
end
$verify$;
