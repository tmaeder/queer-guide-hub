-- Nightly cron timeout repairs (2026-12-13).
--
-- Nine automations were dying on "canceling statement due to statement timeout",
-- mostly 02:00-05:00 UTC; five had auto-paused and lost their cron.job row.
-- The instance is CPU/IO starved at night (a 15k-buffer, all-cache index scan of
-- events measured 1.8 s), so every job runs slower than it did a week ago. The
-- fixes below remove work first and only raise a budget where the work is real.
--
--   admin_automation_runs_purge   runtime_jobs.automation_run_id (FK ON DELETE SET NULL)
--                                 had no index: every pruned run seq-scanned runtime_jobs.
--                                 45k runs were waiting to be pruned. Plus a 300 s budget for catch-up nights.
--   ingestion_staging_retention   outxout_sync_entities.staging_id and prideplaces_scan_work.staging_id
--                                 (FKs onto ingestion_staging) had no index: every deleted staging row
--                                 seq-scanned a 31 MB table (413 rows took 85 s on 12-09; with the index
--                                 400 rows took 5.5 s). 4.4k rows are waiting after six paused nights.
--   event_programme_link          the parent_ref scan of event_sources detoasted all 95k payloads
--                                 (26 s) to find 395 rows -> partial index. The despaced umbrella title
--                                 was recomputed per (child, umbrella) pair -> computed once per umbrella.
--                                 It ran 103-120 s all week, so the job also gets 300 s.
--   event_quality_cluster_refresh re-ran two regexes over 44M chars of descriptions every night (> 58 s alone).
--                                 Fingerprints are now cached per event and recomputed only when md5(description)
--                                 changes (measured 4 ms/row: 10k rows took 41 s; md5 of all 92k took 1 s;
--                                 200-700 descriptions change per day). The first ~4 nights fill the cache in
--                                 30k chunks and leave the previous cluster snapshot untouched until it is whole.
--   marketplace_register_brands   rewrote all ~5.3k brands every week (updated_at=now()), firing
--                                 log_content_revision and friends on each; measured 27-44 real changes.
--                                 The upsert now skips rows whose values did not change. The aggregate
--                                 itself still took 77 s in a dry run, so the weekly job gets 300 s.
--   detect_stale_venues           scanned venues twice and updated up to 1500 venues. Each venue UPDATE
--                                 fires ~20 row triggers: a 300-row dry run took 96 s. One scan, batch 150
--                                 and a 300 s budget (583 pending -> four nights; a normal night flags 0-40).
--   city_quality_issue_sync       computed _city_quality_full_profile() twice per run (the run, then again
--                                 inside _city_quality_scorecard()). The scorecard now reads the run's
--                                 temp table when it exists.
--   business_brand_quality_refresh, review_automatic_resolution
--                                 15-minute crons whose typical run is 25-40 s but spikes past their
--                                 120 s / 90 s budgets under load. Budget raised to 300 s; both keep their
--                                 advisory locks, so a slow run cannot overlap the next one.
--
-- The five auto-paused rows are re-enabled (only if still auto-paused: a row a human
-- paused stays paused) and their cron.job rows recreated: cron-type rows through
-- admin_automation_effective_command so run tracking stays wrapped, rpc-type rows
-- explicitly because sync_automations_to_cron cannot schedule them.

select set_config('statement_timeout', '600s', false);

-- 1. Missing FK indexes -----------------------------------------------------------

create index if not exists runtime_jobs_automation_run_id_idx
  on public.runtime_jobs (automation_run_id);

create index if not exists outxout_sync_entities_staging_id_idx
  on public.outxout_sync_entities (staging_id);

create index if not exists prideplaces_scan_work_staging_id_idx
  on public.prideplaces_scan_work (staging_id);

-- The predicate must stay byte-identical to the one in run_event_programme_link's
-- ref CTE, or the planner cannot use this index.
create index if not exists event_sources_parent_ref_event_idx
  on public.event_sources (event_id)
  where ((payload -> 'normalized') -> 'metadata') ? 'parent_ref';

-- 2. event_programme_link: despaced umbrella title computed once per umbrella ------

do $patch$
declare
  v_def text := pg_get_functiondef('public.run_event_programme_link(integer)'::regprocedure);
  a1 constant text := 'select p.* from live p';
  b1 constant text := 'select p.*, nullif(regexp_replace(public.dedup_despace(p.title), ''\d{4}'', '''', ''g''), '''') as title_key from live p';
  a2 constant text := 'r.ref_name = nullif(regexp_replace(public.dedup_despace(p.title), ''\d{4}'', '''', ''g''), '''')';
  b2 constant text := 'r.ref_name = p.title_key';
begin
  if position('title_key' in v_def) > 0 then
    raise notice 'run_event_programme_link already carries title_key';
  elsif (length(v_def) - length(replace(v_def, a1, ''))) / length(a1) <> 1
     or (length(v_def) - length(replace(v_def, a2, ''))) / length(a2) <> 1 then
    raise warning 'run_event_programme_link anchors not found exactly once; left unchanged';
  else
    execute replace(replace(v_def, a1, b1), a2, b2);
  end if;
end
$patch$;

-- 3. event_quality_cluster_refresh: cached description fingerprints ---------------

create table if not exists api_private.event_description_fingerprints (
  event_id uuid primary key,
  description_md5 text not null,
  fingerprint text,
  computed_at timestamptz not null default now()
);
revoke all on table api_private.event_description_fingerprints from public, anon, authenticated;

create or replace function public.run_event_quality_cluster_refresh()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_desc int; v_img int; v_queued int; v_filled int; v_backlog int;
begin
  if not pg_try_advisory_xact_lock(hashtext('event_quality_cluster_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  -- md5 over every description is cheap; the two regexes are not (44M chars).
  -- They only run for events whose description changed since the last refresh.
  create temp table _raw on commit drop as
    select id, md5(coalesce(description,'')) as description_md5
    from public.events where duplicate_of_id is null;
  create temp table _stale on commit drop as
    select r.id from _raw r
    left join api_private.event_description_fingerprints c on c.event_id = r.id
    where c.description_md5 is distinct from r.description_md5;
  insert into api_private.event_description_fingerprints(event_id, description_md5, fingerprint, computed_at)
  select e.id, md5(coalesce(e.description,'')),
         case when length(x.n) >= 20 then md5(x.n) end, now()
  from (select id from _stale order by id limit 30000) s
  join public.events e on e.id = s.id
  cross join lateral (select lower(regexp_replace(
           btrim(regexp_replace(coalesce(e.description,''),'<[^>]*>',' ','g')),
           '\s+',' ','g')) as n) x
  on conflict (event_id) do update
    set description_md5 = excluded.description_md5,
        fingerprint = excluded.fingerprint,
        computed_at = excluded.computed_at;
  get diagnostics v_filled = row_count;
  v_backlog := greatest((select count(*) from _stale)::int - v_filled, 0);
  if v_backlog > 0 then
    -- A partial cache would undercount clusters and queue rescans for events whose
    -- membership did not change. Keep the previous snapshot until the cache is whole.
    return jsonb_build_object('warming', true, 'fingerprints_computed', v_filled, 'backlog', v_backlog);
  end if;
  delete from api_private.event_description_fingerprints c
  where not exists (select 1 from _raw r where r.id = c.event_id);

  create temp table _fp on commit drop as
    select r.id, c.fingerprint
    from _raw r join api_private.event_description_fingerprints c on c.event_id = r.id;
  create temp table _img on commit drop as
    select distinct e.id, u.url
    from public.events e cross join lateral unnest(coalesce(e.images,'{}'::text[])) u(url)
    where e.duplicate_of_id is null and nullif(btrim(u.url),'') is not null;
  create temp table _old_desc on commit drop as
    select fingerprint, event_count from public.event_quality_description_clusters;
  create temp table _old_img on commit drop as
    select image_url, event_count from public.event_quality_image_clusters;

  delete from public.event_quality_description_clusters;
  insert into public.event_quality_description_clusters(fingerprint,event_count,sample,refreshed_at)
  with repeated as materialized (
    select fingerprint,count(*)::int event_count from _fp
    where fingerprint is not null group by fingerprint having count(*)>1
  )
  select r.fingerprint,r.event_count,
    left(min(regexp_replace(btrim(e.description),'\s+',' ','g')),240),now()
  from repeated r join _fp f using(fingerprint)
  join public.events e on e.id=f.id
  group by r.fingerprint,r.event_count;
  get diagnostics v_desc = row_count;

  delete from public.event_quality_image_clusters;
  insert into public.event_quality_image_clusters(image_url,event_count,refreshed_at)
  select url, count(*)::int, now() from _img group by url having count(*) > 1;
  get diagnostics v_img = row_count;

  -- Only events whose cluster membership changed need a new assessment.
  insert into api_private.event_quality_cluster_rescan(event_id)
  select f.id from _fp f
  where f.fingerprint in (
    select coalesce(n.fingerprint, o.fingerprint)
    from public.event_quality_description_clusters n
    full join _old_desc o on o.fingerprint = n.fingerprint
    where n.event_count is distinct from o.event_count)
  union
  select i.id from _img i
  where i.url in (
    select coalesce(n.image_url, o.image_url)
    from public.event_quality_image_clusters n
    full join _old_img o on o.image_url = n.image_url
    where n.event_count is distinct from o.event_count)
  on conflict do nothing;
  get diagnostics v_queued = row_count;

  return jsonb_build_object('description_clusters',v_desc,'image_clusters',v_img,
                            'events_queued',v_queued,'fingerprints_computed',v_filled);
end;
$function$;

-- 4. marketplace_register_brands: skip rows whose values did not change ------------

create or replace function public.marketplace_register_brands()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE v_count int;
BEGIN
  WITH src AS MATERIALIZED (
    SELECT public.marketplace_normalize_brand(brand) AS brand_key, brand, source_type, external_url
    FROM public.marketplace_listings
    WHERE status = 'active'
  ), agg AS (
    SELECT
      brand_key,
      (array_agg(brand ORDER BY length(brand)))[1] AS display_name,
      count(*)::int AS product_count,
      mode() WITHIN GROUP (ORDER BY source_type) AS top_source,
      (array_agg(external_url ORDER BY external_url) FILTER (WHERE external_url IS NOT NULL))[1] AS sample_url,
      public.marketplace_brand_name_signal(
        string_agg(DISTINCT brand, ' ') || ' ' || coalesce(mode() WITHIN GROUP (ORDER BY source_type),'')
      ) AS suggested
    FROM src
    WHERE brand_key IS NOT NULL
    GROUP BY brand_key
  )
  INSERT INTO public.marketplace_brands
    (brand_key, display_name, product_count, top_source, sample_url, suggested_tags, detection_source, status)
  SELECT brand_key, display_name, product_count, top_source, sample_url,
         coalesce(suggested,'{}'::text[]),
         CASE WHEN coalesce(suggested,'{}'::text[]) <> '{}' THEN 'name_signal' ELSE 'registry' END,
         'pending'
  FROM agg
  ON CONFLICT (brand_key) DO UPDATE SET
    display_name  = CASE WHEN public.marketplace_brands.status = 'pending'
                          THEN EXCLUDED.display_name ELSE public.marketplace_brands.display_name END,
    product_count = EXCLUDED.product_count,
    top_source    = EXCLUDED.top_source,
    sample_url    = coalesce(public.marketplace_brands.sample_url, EXCLUDED.sample_url),
    suggested_tags = CASE WHEN public.marketplace_brands.status = 'pending'
                          THEN EXCLUDED.suggested_tags ELSE public.marketplace_brands.suggested_tags END,
    updated_at    = now()
  -- An unchanged brand is not rewritten: each write fires log_content_revision and
  -- the brand quality triggers, and ~99% of weekly rows were identical.
  WHERE (public.marketplace_brands.display_name, public.marketplace_brands.product_count,
         public.marketplace_brands.top_source, public.marketplace_brands.sample_url,
         public.marketplace_brands.suggested_tags)
    IS DISTINCT FROM
        (CASE WHEN public.marketplace_brands.status = 'pending'
              THEN EXCLUDED.display_name ELSE public.marketplace_brands.display_name END,
         EXCLUDED.product_count,
         EXCLUDED.top_source,
         coalesce(public.marketplace_brands.sample_url, EXCLUDED.sample_url),
         CASE WHEN public.marketplace_brands.status = 'pending'
              THEN EXCLUDED.suggested_tags ELSE public.marketplace_brands.suggested_tags END);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  -- 'brands' counts rows written (inserted or changed), not brands seen.
  RETURN jsonb_build_object('brands', v_count);
END; $function$;

-- 5. detect_stale_venues: one scan, smaller batch ----------------------------------

create or replace function public.run_detect_stale_venues(p_stale_after_days integer default 180, p_batch integer default 150)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_automation_id uuid; v_run_id bigint; v_enabled boolean;
  v_started_at timestamptz := now(); v_flagged int := 0; v_pending int := 0;
  v_ids uuid[];
begin
  select id, enabled into v_automation_id, v_enabled
    from public.admin_automations where slug = 'detect_stale_venues';
  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'detect_stale_venues', v_started_at, 'success', 0, 0)
  returning id into v_run_id;
  if v_enabled is distinct from true then
    update public.admin_automation_runs set finished_at = now(),
      summary = jsonb_build_object('skipped', true, 'reason', 'paused') where id = v_run_id;
    update public.admin_automations set last_run_at = v_started_at, last_run_status = 'paused'
      where id = v_automation_id;
    return jsonb_build_object('skipped', true, 'reason', 'paused');
  end if;
  -- One scan serves both the batch and the pending count; it used to run twice.
  select coalesce(array_agg(v.id order by v.id), '{}'::uuid[]) into v_ids
    from public.venues v
   where v.closed_at is null and v.duplicate_of_id is null
     and v.needs_attention is distinct from true
     and coalesce((select max(vs.last_seen_at) from public.venue_sources vs
                    where vs.venue_id = v.id), v.created_at)
         < now() - (p_stale_after_days || ' days')::interval;
  update public.venues v set needs_attention = true
   where v.id = any(v_ids[1:greatest(p_batch, 0)])
     and v.needs_attention is distinct from true;
  get diagnostics v_flagged = row_count;
  v_pending := greatest(cardinality(v_ids) - least(cardinality(v_ids), greatest(p_batch, 0)), 0);
  update public.admin_automation_runs
     set finished_at = now(), items_examined = v_flagged + v_pending, items_changed = v_flagged,
         summary = jsonb_build_object('flagged', v_flagged, 'pending', v_pending,
                                      'stale_after_days', p_stale_after_days)
   where id = v_run_id;
  update public.admin_automations set last_run_at = v_started_at, last_run_status = 'success'
    where id = v_automation_id;
  return jsonb_build_object('flagged', v_flagged, 'pending', v_pending);
exception when others then
  update public.admin_automation_runs set finished_at = now(), status = 'error', error = sqlerrm
    where id = v_run_id;
  update public.admin_automations set last_run_at = v_started_at, last_run_status = 'error'
    where id = v_automation_id;
  return jsonb_build_object('error', sqlerrm);
end;
$function$;

-- 6. city_quality_issue_sync: one profile computation per run ----------------------

do $patch$
declare
  v_run text := pg_get_functiondef('public.run_city_quality_issue_sync(integer)'::regprocedure);
  v_pat constant text := 'select id, name, slug, seo_indexable, publication_ready, issue_codes, blockers\s+from public\._city_quality_full_profile\(\)';
  v_lang text;
  v_sql text;
  v_anchor constant text := 'select * from public._city_quality_full_profile()';
begin
  -- The run keeps every profile column so the scorecard can read the same table.
  if regexp_count(v_run, v_pat) = 1 then
    execute regexp_replace(v_run, v_pat, 'select * from public._city_quality_full_profile()');
  elsif position('select * from public._city_quality_full_profile()' in v_run) = 0 then
    raise warning 'run_city_quality_issue_sync profile anchor not found; left unchanged';
  end if;

  select l.lanname, p.prosrc into v_lang, v_sql
    from pg_proc p join pg_language l on l.oid = p.prolang
   where p.oid = 'public._city_quality_scorecard()'::regprocedure;
  if v_lang <> 'sql' then
    raise notice '_city_quality_scorecard is already %', v_lang;
  elsif (length(v_sql) - length(replace(v_sql, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise warning '_city_quality_scorecard profile anchor not found exactly once; left unchanged';
  else
    v_sql := rtrim(btrim(replace(v_sql, v_anchor, 'select * from __CQ_SOURCE__')), '; ' || chr(10));
    -- Same query; the profile source is the run's temp table when the run created
    -- one in this transaction, else a fresh computation (admin reads).
    execute format($f$
      create or replace function public._city_quality_scorecard()
       returns jsonb
       language plpgsql
       stable security definer
       set search_path to 'public', 'pg_temp'
      as %L$f$,
      'declare v jsonb; begin execute replace(' || quote_literal(v_sql) || ', ''__CQ_SOURCE__'', '
      || 'case when to_regclass(''pg_temp._cq_profile'') is not null then ''pg_temp._cq_profile'' '
      || 'else ''public._city_quality_full_profile()'' end) into v; return v; end');
  end if;
end
$patch$;

-- 7. Budgets, batch size, re-enable and cron -------------------------------------

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb(regexp_replace(action->>'command',
         'statement_timeout\s*=\s*''[0-9]+s''', 'statement_timeout=''300s''')))
 where slug in ('business_brand_quality_refresh', 'review_automatic_resolution')
   and action->>'command' ~ 'statement_timeout\s*=\s*''[0-9]+s''';

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SET statement_timeout=''300s''; SELECT public.prune_admin_automation_runs(30);'::text))
 where slug = 'admin_automation_runs_purge'
   and btrim(action->>'command') = 'SELECT public.prune_admin_automation_runs(30);';

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SET statement_timeout=''300s''; SELECT public.run_detect_stale_venues(180, 150);'::text))
 where slug = 'detect_stale_venues'
   and action->>'command' ~ 'run_detect_stale_venues\(\s*180\s*,\s*1500\s*\)';

update public.admin_automations
   set enabled = true, consecutive_failures = 0, last_run_status = null
 where slug in ('business_brand_quality_refresh', 'city_quality_issue_sync', 'detect_stale_venues',
                'ingestion_staging_retention', 'review_automatic_resolution')
   and enabled = false and lifecycle_state = 'auto_paused';

do $cron$
declare r record; v_cmd text;
begin
  for r in
    select slug, schedule, action from public.admin_automations
     where enabled and slug in ('business_brand_quality_refresh', 'city_quality_issue_sync', 'detect_stale_venues',
                                'ingestion_staging_retention', 'review_automatic_resolution',
                                'admin_automation_runs_purge', 'marketplace_register_brands',
                                'event_programme_link')
  loop
    if r.action->>'type' = 'rpc' then
      -- rpc rows are not managed by sync_automations_to_cron, so the budget lives
      -- on the job only (the registry keeps the plain call).
      v_cmd := 'SET statement_timeout=''300s''; ' || coalesce(nullif(btrim(r.action->>'command'), ''),
        'SELECT public.' || (r.action->>'fn') || '(' || coalesce((
           select string_agg(a.key || ' => ' || quote_literal(a.value), ', ' order by a.key)
             from jsonb_each_text(r.action->'args') a), '') || ');');
    else
      v_cmd := public.admin_automation_effective_command(r.slug, r.action->>'command');
    end if;
    if v_cmd is null then
      raise warning 'no command for %; cron not scheduled', r.slug;
      continue;
    end if;
    perform cron.schedule(r.action->>'jobname', r.schedule, v_cmd);
  end loop;
end
$cron$;

-- 8. Postconditions ---------------------------------------------------------------

do $verify$
declare v_missing text;
begin
  select string_agg(i, ', ') into v_missing
    from unnest(array['public.runtime_jobs_automation_run_id_idx', 'public.outxout_sync_entities_staging_id_idx',
                      'public.prideplaces_scan_work_staging_id_idx', 'public.event_sources_parent_ref_event_idx']) i
   where to_regclass(i) is null;
  if v_missing is not null then raise exception 'P1 failed: missing index %', v_missing; end if;

  -- Every enabled row touched here has a live, active cron job with its schedule.
  select string_agg(a.slug, ', ') into v_missing
    from public.admin_automations a
   where a.enabled
     and a.slug in ('business_brand_quality_refresh', 'city_quality_issue_sync', 'detect_stale_venues',
                    'ingestion_staging_retention', 'review_automatic_resolution',
                    'admin_automation_runs_purge', 'marketplace_register_brands', 'event_programme_link')
     and not exists (select 1 from cron.job j
                      where j.jobname = a.action->>'jobname' and j.active and j.schedule = a.schedule);
  if v_missing is not null then raise exception 'P2 failed: enabled without cron job: %', v_missing; end if;

  -- A live cron must run what the registry says (cron rows: the wrapped form).
  select string_agg(a.slug, ', ') into v_missing
    from public.admin_automations a join cron.job j on j.jobname = a.action->>'jobname'
   where a.enabled and a.action->>'type' = 'cron'
     and a.slug in ('business_brand_quality_refresh', 'detect_stale_venues', 'review_automatic_resolution',
                    'admin_automation_runs_purge')
     and j.command is distinct from public.admin_automation_effective_command(a.slug, a.action->>'command');
  if v_missing is not null then raise exception 'P3 failed: cron command drift: %', v_missing; end if;

  if exists (select 1 from public.admin_automations
              where slug in ('business_brand_quality_refresh', 'review_automatic_resolution')
                and action->>'command' ~ 'statement_timeout\s*=\s*''(90|120)s''') then
    raise exception 'P4 failed: a 15-minute cron still carries the old statement_timeout';
  end if;

  if to_regclass('api_private.event_description_fingerprints') is null then
    raise exception 'P5 failed: fingerprint cache table missing';
  end if;
end
$verify$;

reset statement_timeout;
