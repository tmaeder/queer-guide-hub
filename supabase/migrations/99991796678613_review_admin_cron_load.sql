-- Cut DB time of the admin and review crons ranked 5-9 by cron DB time.
--
-- Measured on prod 2026-12-07 ~20:40-21:30 UTC. Each function was run in a
-- transaction forced to roll back, with per-step clock timings, and the hot
-- queries under EXPLAIN (ANALYZE, BUFFERS). The instance is CPU-starved, so
-- wall times are inflated; buffer counts and "found nothing" counts are the
-- evidence, the milliseconds are context.
--
--   review_autonomy                */2   ~8 s/run (2.8 s when it finds nothing)
--     Decides something in most runs (event findings accepted in 465 of the
--     last 720 minutes), but ~17 per run against a batch of 1,000. Nothing in
--     it is time-critical. Every 10 minutes: 720 -> 144 runs/day.
--
--   admin_counts_refresh           */5   ~18-21 s/run
--     Profiled per count: the glossary count (tag_editorial_queue) 5.9 s,
--     open event_quality_issues 1.2 s, observance coverage 0.9 s. Badge counts
--     with counts_as_of shown to the reader. Every 15 minutes, and the glossary
--     count gets the prefilter below.
--
--   tag editorial issues (admin_counts glossary count, review worklist source)
--     Every issue arm requires publication_role='article', or a utility /
--     entity_redirect row that is seo_indexable. The base CTE evaluated all
--     7,095 active tags and built 8 jsonb evidence objects for each; only 1,496
--     can produce an issue. The same predicate is added to the base CTE of
--     both copies of the logic (the view and api_private.tag_editorial_queue),
--     so the result set is identical. Measured: 5.6 s -> 2.5 s, same buffers
--     (the cost was per-row CPU, not reads).
--
--   review_automatic_resolution    7-59/15  ~50-60 s/run, one 90 s timeout in 3 h
--     Four of its trailing sweeps found NOTHING and took 44 s of it:
--       reconcile_historical_event_brevity      15.5 s, 0 candidates
--       reconcile_dead_review_groups            11.2 s, 0
--       reconcile_publisher_event_copy         10.6 s, 0
--       reconcile_historical_event_copy_absence  6.7 s, 0
--     (event_quality_issues resolved by the two historical ones in 7 days: 0.)
--     They now run at most once per 3 hours on the cron path; manual and dry
--     runs still run them every time. The last-run time lives in
--     api_private.cron_sweep_state and is written in the same transaction, so a
--     run that times out does not count as having swept.
--
--   admin_automation_reap          * * * * *  ~3 s/run
--     Joined net._http_response on id, which has no index (net is owned by
--     supabase_admin), so every minute seq-scanned the whole response table:
--     2,728 of the query's 2,982 buffers. The join now also bounds
--     resp.created, which IS indexed, using the request's own time window (the
--     same window the join already enforced). A request with no created_at
--     keeps the old any-time match; a run with no requests scans nothing.
--     Measured: 2,982 -> 245 buffers, 607 ms -> 43 ms.
--
-- Not changed: review_worklist_refresh. 32 s of its ~51 s is reading the
-- review source views; event_quality (28.8k buffers) and general_review (20.5k)
-- hash-join all of events / cities / personalities. Those views are shared with
-- admin_review_queue_top_refresh, which reads them unfiltered and is better
-- served by the hash joins, so rewriting them is not a win for both. It does
-- get the tag editorial prefilter.
--
-- The registry is canonical: each admin_automations row is updated and the
-- live cron job is aligned in the same statement.

create table if not exists api_private.cron_sweep_state (
  slug   text primary key,
  ran_at timestamptz not null
);
revoke all on table api_private.cron_sweep_state from public, anon, authenticated;

do $patch$
declare
  v_src  text;
  v_code text;
  v_from text;
  v_to   text;
  v_n    int;
begin
  -- 1. Tag editorial issues: same predicate in both copies of the logic.
  v_src := pg_get_viewdef('public.admin_review_tag_editorial_issues'::regclass);
  if position('publication_role = ANY (ARRAY[''utility''::text, ''entity_redirect''::text])' in v_src) = 0 then
    v_from := 'WHERE (t.status = ''active''::text)';
    v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
    if v_n <> 1 then
      raise exception 'admin_review_tag_editorial_issues: base filter found % times, expected 1', v_n;
    end if;
    execute 'create or replace view public.admin_review_tag_editorial_issues as '
      || replace(rtrim(v_src, '; ' || chr(10)), v_from,
           'WHERE (t.status = ''active''::text) AND ((t.publication_role = ''article''::text) OR ((t.publication_role = ANY (ARRAY[''utility''::text, ''entity_redirect''::text])) AND t.seo_indexable))');
  end if;

  v_src := pg_get_functiondef('api_private.tag_editorial_queue(integer,integer,text)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('api_private.tag_editorial_queue(integer,integer,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('t.publication_role in (''utility'',''entity_redirect'')' in v_code) = 0 then
    v_from := 'from public.unified_tags t where t.status=''active''';
    v_n := (length(v_code) - length(replace(v_code, v_from, ''))) / length(v_from);
    if v_n <> 1 then
      raise exception 'tag_editorial_queue: base filter found % times, expected 1', v_n;
    end if;
    execute replace(v_src, v_from, v_from
      || ' and (t.publication_role=''article'' or (t.publication_role in (''utility'',''entity_redirect'') and t.seo_indexable))');
  end if;

  -- 2. Reaper: bound the response lookup by the indexed created column.
  v_src := pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('THEN ''infinity''::timestamptz ELSE ''-infinity''::timestamptz' in v_code) = 0 then
    v_from := '          AND (req.created_at IS NULL
               OR (resp.created >= req.created_at
                   AND resp.created <= req.created_at
                       + make_interval(secs => (COALESCE(req.timeout_ms, 5000) / 1000.0) + p_grace_seconds)))';
    v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
    if v_n <> 1 then
      raise exception 'admin_automation_reap_runs: response window found % times, expected 1', v_n;
    end if;
    -- Same window, written as a range on resp.created so the created index
    -- serves it. NULL created_at keeps the any-time match; a run with no
    -- request (req.* NULL) gets an empty range instead of a full scan.
    execute replace(v_src, v_from,
'          AND resp.created >= COALESCE(req.created_at,
                CASE WHEN req.request_id IS NULL THEN ''infinity''::timestamptz ELSE ''-infinity''::timestamptz END)
          AND resp.created <= COALESCE(req.created_at
                + make_interval(secs => (COALESCE(req.timeout_ms, 5000) / 1000.0) + p_grace_seconds),
                ''infinity''::timestamptz)');
  end if;

  -- 3. Automatic resolution: the four empty heavy sweeps at most every 3 hours.
  v_src := pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('v_heavy' in v_code) = 0 then
    foreach v_from in array array[
      'v_committed integer:=0; v_recovered integer:=0;',
      'then return ''{"skipped":"paused"}''; end if;',
      'public.reconcile_historical_event_brevity(v_limit,p_dry_run)',
      'public.reconcile_historical_event_copy_absence(v_limit,p_dry_run)',
      'api_private.reconcile_publisher_event_copy(v_limit,p_dry_run)',
      'api_private.reconcile_dead_review_groups(v_limit,p_dry_run)'
    ] loop
      v_n := (length(v_code) - length(replace(v_code, v_from, ''))) / length(v_from);
      if v_n <> 1 then
        raise exception 'run_review_automatic_resolution: anchor "%" found % times, expected 1', v_from, v_n;
      end if;
    end loop;

    v_src := replace(v_src, 'v_committed integer:=0; v_recovered integer:=0;',
      'v_committed integer:=0; v_recovered integer:=0; v_heavy boolean;');
    v_src := replace(v_src, 'then return ''{"skipped":"paused"}''; end if;',
      'then return ''{"skipped":"paused"}''; end if;
 -- Four trailing sweeps cost ~44 s and usually find nothing: on the cron path
 -- they run at most every 3 hours. Manual and dry runs always run them.
 v_heavy := p_dry_run or auth.uid() is not null or not exists(
  select 1 from api_private.cron_sweep_state s
  where s.slug=''review_automatic_resolution.heavy'' and s.ran_at > now()-interval ''3 hours'');
 if v_heavy and not p_dry_run and auth.uid() is null then
  insert into api_private.cron_sweep_state(slug,ran_at) values(''review_automatic_resolution.heavy'',now())
  on conflict(slug) do update set ran_at=excluded.ran_at;
 end if;');
    v_src := replace(v_src, 'public.reconcile_historical_event_brevity(v_limit,p_dry_run)',
      'case when v_heavy then public.reconcile_historical_event_brevity(v_limit,p_dry_run) else jsonb_build_object(''skipped'',true,''reason'',''sweep_interval'') end');
    v_src := replace(v_src, 'public.reconcile_historical_event_copy_absence(v_limit,p_dry_run)',
      'case when v_heavy then public.reconcile_historical_event_copy_absence(v_limit,p_dry_run) else jsonb_build_object(''skipped'',true,''reason'',''sweep_interval'') end');
    v_src := replace(v_src, 'api_private.reconcile_publisher_event_copy(v_limit,p_dry_run)',
      '(case when v_heavy then api_private.reconcile_publisher_event_copy(v_limit,p_dry_run) else jsonb_build_object(''publisher_event_copy_skipped'',''sweep_interval'') end)');
    v_src := replace(v_src, 'api_private.reconcile_dead_review_groups(v_limit,p_dry_run)',
      'case when v_heavy then api_private.reconcile_dead_review_groups(v_limit,p_dry_run) else jsonb_build_object(''skipped'',true,''reason'',''sweep_interval'') end');
    execute v_src;
  end if;
end
$patch$;

do $schedule$
declare
  r record;
begin
  for r in
    select * from (values
      ('review_autonomy',       '6-59/10 * * * *'),
      ('admin_counts_refresh',  '9-59/15 * * * *')
    ) as v(slug, sched)
  loop
    update public.admin_automations
       set schedule = r.sched, updated_at = now()
     where slug = r.slug and schedule is distinct from r.sched;

    perform cron.alter_job(j.jobid, schedule => r.sched)
       from public.admin_automations a
       join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
      where a.slug = r.slug
        and j.schedule is distinct from r.sched;
  end loop;
end
$schedule$;

do $verify$
declare
  v_bad  int;
  v_code text;
begin
  if position('''utility''::text, ''entity_redirect''::text' in pg_get_viewdef('public.admin_review_tag_editorial_issues'::regclass)) = 0 then
    raise exception 'admin_review_tag_editorial_issues lacks the role prefilter';
  end if;
  if position('t.publication_role in (''utility'',''entity_redirect'')' in
       regexp_replace(pg_get_functiondef('api_private.tag_editorial_queue(integer,integer,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'tag_editorial_queue lacks the role prefilter';
  end if;

  v_code := regexp_replace(pg_get_functiondef('public.admin_automation_reap_runs(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('THEN ''infinity''::timestamptz ELSE ''-infinity''::timestamptz' in v_code) = 0
     or position('req.created_at IS NULL' in v_code) > 0 then
    raise exception 'admin_automation_reap_runs still joins responses without the created range';
  end if;

  v_code := regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if (length(v_code) - length(replace(v_code, 'case when v_heavy then', ''))) / length('case when v_heavy then') <> 4 then
    raise exception 'run_review_automatic_resolution: expected 4 gated sweeps';
  end if;

  -- A fresh or snapshot database may carry neither row; only a row that
  -- exists and still holds another schedule is a failure.
  select count(*) into v_bad
    from (values
      ('review_autonomy',       '6-59/10 * * * *'),
      ('admin_counts_refresh',  '9-59/15 * * * *')
    ) as v(slug, sched)
    left join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', v.slug)
   where (a.slug is not null and a.schedule is distinct from v.sched)
      or (j.jobid is not null and j.schedule is distinct from v.sched);
  if v_bad <> 0 then
    raise exception 'review/admin cron load: % schedule(s) not applied', v_bad;
  end if;
end
$verify$;
