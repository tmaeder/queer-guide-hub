-- Run the city completeness and trust recomputes over a moving window of cities.
--
-- Both nightly jobs had failed every night since 2026-12-05 (last success
-- 2026-12-04) on statement timeouts, and city_trust_recompute auto-paused and
-- lost its cron job. Each was one UPDATE over its whole scope, and the scope had
-- grown from about 4,000 cities to 16,257 of 19,187. Every failed run rolled
-- back, so the scope never shrank and every night failed the same way.
--
-- Measured on prod 2026-12-12 in a rolled-back transaction, 1,000 cities of the
-- completeness scope: compute_city_completeness 14.5 s, and the UPDATE of the
-- 228 rows whose score changed 35.4 s, i.e. about 155 ms per written row (the
-- unscoped trg_sync_geo_spine and trg_content_revision fire on every city
-- UPDATE). The whole scope therefore needs roughly 230 s of compute plus about
-- 3,700 written rows, well past any timeout.
--
-- Each run now covers the next v_window cities by id, after the window the
-- previous successful run recorded in its summary (window_hi). The scope
-- predicate and every scope arm of the trust recompute are unchanged; they are
-- only restricted to the window. A failed run records no window_hi, so the next
-- run retries the same window. After the last city the window wraps to the
-- start. p_force is windowed too.
--
-- Window sizes: completeness 1,000 (worst case, every row changing, about 170 s
-- under its 300 s timeout), trust 500 (about 80 s worst case). Both now run
-- every two hours on quiet minutes (:14 and :44, even hours, so neither lands
-- in the 03:20-03:45 burst), which covers all cities in about 1.6 and 3.2 days.
--
-- The function bodies are PATCHED from pg_get_functiondef, not restated, so
-- nothing else in them can be reverted by this file. Each anchor must occur
-- exactly once; a body already carrying the window is left alone.
--
-- city_trust_recompute is re-enabled and its cron job recreated. It is an rpc
-- automation, which sync_automations_to_cron does not recreate, and its command
-- now sets a 300 s statement_timeout like the completeness job.
--
-- Undo: restore both bodies from 99991791920004 / the completeness migration,
-- set the schedules back to '30 3 * * *' and '45 3 * * *'.

do $patch$
declare
  r          record;
  v_def      text;
  v_anchor   text;
  v_new      text;
  v_pairs    text[][];
  i          int;
begin
  for r in
    select * from (values
      ('run_city_completeness_recompute', 1000),
      ('run_city_trust_recompute',         500)
    ) as t(fn, win)
  loop
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if v_def is null then
      raise exception '% does not exist', r.fn;
    end if;
    if position('window_hi' in v_def) > 0 then
      raise notice '% already windowed; left alone', r.fn;
      continue;
    end if;

    v_pairs := array[
      array[
        E'  v_examined      int := 0;\nBEGIN\n',
        E'  v_examined      int := 0;\n  v_window        int := ' || r.win || E';\n'
        || E'  v_lo            uuid;\n  v_hi            uuid;\nBEGIN\n'
      ],
      array[
        E'  END IF;\n\n  WITH scope AS (',
        E'  END IF;\n\n'
        || E'  -- Window (99991797065203): the v_window cities after the last\n'
        || E'  -- successful run''s window_hi, wrapping to the start after the end.\n'
        || E'  SELECT (r.summary->>''window_hi'')::uuid INTO v_lo\n'
        || E'    FROM public.admin_automation_runs r\n'
        || E'   WHERE r.automation_id = v_automation_id AND r.status = ''success''\n'
        || E'     AND r.summary ? ''window_hi''\n'
        || E'   ORDER BY r.started_at DESC LIMIT 1;\n'
        || E'  SELECT w.id INTO v_hi FROM (SELECT ci.id FROM public.cities ci\n'
        || E'    WHERE v_lo IS NULL OR ci.id > v_lo ORDER BY ci.id LIMIT v_window) w\n'
        || E'   ORDER BY w.id DESC LIMIT 1;\n'
        || E'  IF v_hi IS NULL THEN\n'
        || E'    v_lo := NULL;\n'
        || E'    SELECT w.id INTO v_hi FROM (SELECT ci.id FROM public.cities ci\n'
        || E'      ORDER BY ci.id LIMIT v_window) w ORDER BY w.id DESC LIMIT 1;\n'
        || E'  END IF;\n\n'
        || E'  WITH scope AS ('
      ],
      array[
        E'    FROM public.cities c\n    WHERE c.duplicate_of_id IS NULL\n',
        E'    FROM public.cities c\n    WHERE c.duplicate_of_id IS NULL\n'
        || E'      AND (v_lo IS NULL OR c.id > v_lo) AND c.id <= v_hi\n'
      ],
      array[
        $q$summary=jsonb_build_object('rescored',v_changed,'examined',v_examined,'forced',p_force)$q$,
        $q$summary=jsonb_build_object('rescored',v_changed,'examined',v_examined,'forced',p_force,'window',v_window,'window_lo',v_lo,'window_hi',v_hi)$q$
      ]
    ];

    for i in 1 .. array_length(v_pairs, 1) loop
      v_anchor := v_pairs[i][1];
      v_new    := v_pairs[i][2];
      if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
        raise exception '%: anchor % does not occur exactly once', r.fn, i;
      end if;
      v_def := replace(v_def, v_anchor, v_new);
    end loop;

    execute v_def;
  end loop;
end
$patch$;

-- Schedules: registry first (the reconciler reads it), then the live cron.
do $schedule$
declare
  v_job bigint;
begin
  update public.admin_automations
     set schedule = '14 */2 * * *'
   where slug = 'city_completeness_recompute';
  select jobid into v_job from cron.job where jobname = 'city_completeness_recompute';
  if v_job is null then
    raise notice 'city_completeness_recompute has no cron job; schedule left to the registry';
  else
    perform cron.alter_job(v_job, schedule => '14 */2 * * *');
  end if;

  update public.admin_automations
     set schedule = '44 */2 * * *', enabled = true, consecutive_failures = 0
   where slug = 'city_trust_recompute';
  select jobid into v_job from cron.job where jobname = 'city_trust_recompute';
  if v_job is null then
    -- Soft precondition: a fresh or CI database may have no registry row.
    if exists (select 1 from public.admin_automations where slug = 'city_trust_recompute') then
      perform cron.schedule('city_trust_recompute', '44 */2 * * *',
        $cmd$SET statement_timeout='300s'; SELECT public.run_city_trust_recompute();$cmd$);
    end if;
  else
    perform cron.alter_job(v_job, schedule => '44 */2 * * *', active => true,
      command => $cmd$SET statement_timeout='300s'; SELECT public.run_city_trust_recompute();$cmd$);
  end if;
end
$schedule$;

do $verify$
declare
  v_src text;
begin
  for v_src in
    select p.prosrc from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('run_city_completeness_recompute', 'run_city_trust_recompute')
  loop
    if position('c.id <= v_hi' in v_src) = 0
       or position($q$'window_hi',v_hi$q$ in v_src) = 0
       or position('LIMIT v_window' in v_src) = 0 then
      raise exception 'a city recompute is not windowed';
    end if;
  end loop;

  if (select count(*) from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.proname in ('run_city_completeness_recompute', 'run_city_trust_recompute')
         and 'search_path=public' = any(p.proconfig)) <> 2 then
    raise exception 'a city recompute lost its search_path setting';
  end if;

  if exists (select 1 from public.admin_automations where slug = 'city_trust_recompute')
     and not exists (select 1 from cron.job
                      where jobname = 'city_trust_recompute' and active
                        and schedule = '44 */2 * * *') then
    raise exception 'city_trust_recompute is not scheduled';
  end if;
end
$verify$;
