-- city_completeness_recompute and city_trust_recompute: a per-run batch cap and a per-row visit
-- cursor, so both nightly recomputes finish under their timeouts and their scope drains.
--
-- WHAT BROKE. Both jobs failed every night from 2026-12-05 (last success 2026-12-04):
-- completeness with `canceling statement due to statement timeout` inside the geo_places upsert
-- fired by trg_sync_geo_spine (runs up to 518s against a 300s ceiling); trust on the same
-- timeouts in the spine upsert, content_revisions and dedup_despace, until it auto-paused
-- (consecutive_failures = 3) and the nightly automation_cron_sync removed its cron.job row.
-- Neither function had a batch cap: each run was ONE statement over the whole scope, so a
-- failure rolled everything back and the scope could never shrink.
--
-- WHY THE SCOPE GREW (measured 2026-12-12). Scope = live cities with
-- last_verified_at IS NULL OR updated_at > last_verified_at OR last_verified_at < now()-30d:
-- 16,257 of 18,697, against 3,300-5,950 examined per night before. 15,431 are in on the
-- `updated_at > last_verified_at` arm and 14,316 of them were bumped in the last 8 days. The
-- writer is the i18n translation fill: `applySuggestion` writes `name_i18n` with
-- `updated_at = now()`, ~1,900 distinct cities a day (9,661 distinct in 10 days). It does a
-- read-merge-write per locale, so concurrent locale writes clobber each other and the same city
-- is retranslated -- a separate defect, not fixed here. And because trust stamps
-- last_verified_at ONLY on rows whose score changed, every unchanged row stayed in scope for
-- ever: a cap alone, or a cursor kept in the run summary, would cycle through the scope without
-- ever shrinking it.
--
-- THE CURSOR IS A VISIT STAMP IN A SIDE TABLE, NOT A WRITE TO cities. Any UPDATE on cities
-- fans out through trg_sync_geo_spine (geo_places + geo_city_profiles upsert -> search reindex)
-- and trg_content_revision, both unscoped, which is why the unchanged-row write is ruled out.
-- `city_recompute_visits` has no triggers, so stamping every visited row costs one small upsert
-- per row and nothing downstream. Each job reads its scope through
-- eff = greatest(c.last_verified_at, rv.<job>_visited_at), so a row examined and found
-- unchanged leaves scope until it is updated again or 30 days pass -- the meaning the three
-- base arms always had ("verified" = examined by the recompute), now true for unchanged rows.
-- Each run takes at most v_cap rows, oldest eff first, so successive nights cover different
-- rows and the backlog drains at cap per night. `examined` in the run summary keeps its old
-- meaning (scope still open after the run) and is the number that falls night over night;
-- `batch` is the rows this run took.
--
-- EVERY TRUST SCOPE ARM IS KEPT. The live scope WHERE (fillable-gap, thin-page and
-- ghost-regained arms included) is READ from pg_get_functiondef and moved verbatim into the
-- batch selection, with only `c.last_verified_at` replaced by eff in the three base arms. The
-- scope CTE then reads `WHERE c.id = ANY(v_ids)`. These three arms govern seo_indexable and
-- shell_status, so the batch takes every row they select FIRST: a copy of the same WHERE with
-- p_force and the three base arms set to false. Ordering by visit age alone was tried in the
-- dry run and left `triesen` and `spring-hill` (ghost, venues regained) unreached, because a
-- row that ALSO matches a base arm queues behind the whole backlog.
--
-- ONE NEW TRUST ARM. Completeness and trust used the same scope, so a completeness change was
-- always rescored by trust the same night. With separate visit stamps they can diverge, so
-- completeness stamps `completeness_changed_at` on the rows it changed and trust re-opens a row
-- whose completeness changed after its own last visit.
--
-- PATCHED, NOT RESTATED: both bodies are read live and every anchor must occur exactly once,
-- else the migration aborts. Idempotent: a body that already reads city_recompute_visits is
-- left alone.
--
-- CAP 1,500, TWICE A DAY. Measured on prod 2026-12-12: each run pays two full scans of cities
-- (~5.6s each), compute_city_completeness ~8 ms a row, and every CHANGED row ~104 ms of
-- fan-out (spine upsert, profile upsert, search queue, content revision; 100 no-op updates took
-- 10.4s). Dry run at cap 300: completeness 38s cold / 12s warm, trust 28s / 15s. 1,500 rows at
-- the 23-40% change rates seen before puts a run at roughly 40-90s, inside 300s with room for
-- the 2.5x slowdown the 03:3x window showed. One run a night would not drain: inflow is ~1,900
-- re-opens a day from the translation fill plus ~600 rows ageing past 30 days. Two runs a day
-- give 3,000; once the fill finishes, inflow drops to the ageing alone.
--
-- SCHEDULE. completeness 03:30 and 15:30; trust 05:53 and 17:53, out of the saturated
-- 03:20-03:45 burst and still after completeness, whose output it reads. Nothing fixed runs at
-- 15:xx or 17:xx. Trust is an rpc automation, so sync_automations_to_cron cannot recreate its
-- cron (it carries no action.command); this migration does, and resets consecutive_failures.
-- Completeness is re-enabled too if its own failures switched it off (it stood at 2 of 3 on
-- 2026-12-12 and may auto-pause before this merges).

-- 1. The visit-stamp table.
create table if not exists public.city_recompute_visits (
  city_id                 uuid primary key references public.cities(id) on delete cascade,
  completeness_visited_at timestamptz,
  completeness_changed_at timestamptz,
  trust_visited_at        timestamptz
);

comment on table public.city_recompute_visits is
  'Per-city visit stamps for run_city_completeness_recompute / run_city_trust_recompute '
  '(99991797065366). Stamped for every row a run examines, changed or not, so the scope drains '
  'without writing cities (which fans out through trg_sync_geo_spine). Written only by the two '
  'SECURITY DEFINER recomputes.';

alter table public.city_recompute_visits enable row level security;
revoke all on table public.city_recompute_visits from public, anon, authenticated;
grant select, insert, update, delete on table public.city_recompute_visits to service_role;

-- 2. Patch helpers (session-local).
create or replace function pg_temp.patch_once(p_src text, p_old text, p_new text, p_label text)
returns text language plpgsql as $f$
declare
  v_n int;
begin
  v_n := (length(p_src) - length(replace(p_src, p_old, ''))) / nullif(length(p_old), 0);
  if v_n is distinct from 1 then
    raise exception 'city recompute batch patch: anchor "%" found % times, expected exactly 1',
      p_label, coalesce(v_n, 0);
  end if;
  return replace(p_src, p_old, p_new);
end $f$;

-- Replace c.last_verified_at with the effective visit stamp in a base-arm predicate. Exactly
-- three occurrences (the three base arms); anything else means the arms moved and a human must
-- look.
create or replace function pg_temp.eff_arms(p_text text, p_col text, p_label text)
returns text language plpgsql as $f$
declare
  v_n int;
begin
  v_n := (length(p_text) - length(replace(p_text, 'c.last_verified_at', '')))
         / length('c.last_verified_at');
  if v_n <> 3 then
    raise exception 'city recompute batch patch: % carries % c.last_verified_at, expected 3',
      p_label, v_n;
  end if;
  return replace(p_text, 'c.last_verified_at',
                 format('greatest(c.last_verified_at, rv.%s)', p_col));
end $f$;

-- Extract a statement-local segment: from the first p_from at/after p_start to the first p_to
-- after it (p_to excluded).
create or replace function pg_temp.segment(p_src text, p_start text, p_from text, p_to text)
returns text language plpgsql as $f$
declare
  v_tail text;
  v_a int;
  v_b int;
begin
  v_tail := substr(p_src, strpos(p_src, p_start));
  v_a := strpos(v_tail, p_from);
  if strpos(p_src, p_start) = 0 or v_a = 0 then
    raise exception 'city recompute batch patch: segment start "%" / "%" not found', p_start, p_from;
  end if;
  v_b := strpos(substr(v_tail, v_a), p_to);
  if v_b = 0 then
    raise exception 'city recompute batch patch: segment end "%" not found', p_to;
  end if;
  return substr(v_tail, v_a, v_b - 1);
end $f$;

do $patch$
declare
  v_src   text;
  v_out   text;
  v_where text;
  v_count text;
  v_eff   text;
  v_armed text;
  v_trust_extra constant text :=
    E'\n         OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at), ''-infinity''::timestamptz)';
begin
  ---------------------------------------------------------------------------------------------
  -- run_city_completeness_recompute
  ---------------------------------------------------------------------------------------------
  select pg_get_functiondef('public.run_city_completeness_recompute(boolean)'::regprocedure)
    into v_src;
  if v_src is null then
    raise exception 'run_city_completeness_recompute(boolean) not found';
  end if;

  if position('city_recompute_visits' in v_src) > 0 then
    raise notice 'run_city_completeness_recompute already batched; skipping';
  else
    v_out := v_src;
    v_eff := 'greatest(c.last_verified_at, rv.completeness_visited_at)';

    v_out := pg_temp.patch_once(v_out,
      E'  v_examined      int := 0;\nBEGIN',
      E'  v_examined      int := 0;\n'
      || E'  v_cap           int := 1500;\n'
      || E'  v_ids           uuid[] := ''{}'';\n'
      || E'  v_changed_ids   uuid[] := ''{}'';\n'
      || E'  v_batch         int := 0;\nBEGIN',
      'completeness declare');

    -- The live scope WHERE, moved into the batch selection.
    v_where := pg_temp.segment(v_out, 'WITH scope AS (',
                               E'    WHERE c.duplicate_of_id IS NULL', E'\n  ),\n  upd AS (');
    v_out := pg_temp.patch_once(v_out, v_where, '    WHERE c.id = ANY(v_ids)', 'completeness scope where');

    v_out := pg_temp.patch_once(v_out, E'  WITH scope AS (',
      format(E'  -- BATCH + VISIT CURSOR (99991797065366): at most v_cap rows, oldest visit first.\n'
          || E'  -- A row examined and found unchanged is stamped in city_recompute_visits and\n'
          || E'  -- leaves scope until it is updated again or 30 days pass.\n'
          || E'  SELECT coalesce(array_agg(b.id), ''{}''::uuid[]), count(*)::int INTO v_ids, v_batch\n'
          || E'  FROM (\n'
          || E'    SELECT c.id\n'
          || E'    FROM public.cities c\n'
          || E'    LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'
          || E'%s\n'
          || E'    ORDER BY %s ASC NULLS FIRST, c.id\n'
          || E'    LIMIT v_cap\n'
          || E'  ) b;\n\n'
          || E'  WITH scope AS (',
        pg_temp.eff_arms(v_where, 'completeness_visited_at', 'completeness scope where'),
        v_eff),
      'completeness WITH scope');

    v_out := pg_temp.patch_once(v_out,
      E'  SELECT count(*) INTO v_changed FROM upd;',
      E'  SELECT count(*), coalesce(array_agg(id), ''{}''::uuid[]) INTO v_changed, v_changed_ids FROM upd;\n\n'
      || E'  -- VISIT STAMP (99991797065366): every examined row, changed or not. No trigger on this\n'
      || E'  -- table, so nothing fans out. completeness_changed_at re-opens the row for trust.\n'
      || E'  INSERT INTO public.city_recompute_visits AS rv\n'
      || E'    (city_id, completeness_visited_at, completeness_changed_at)\n'
      || E'  SELECT u.id, v_started_at, CASE WHEN u.id = ANY(v_changed_ids) THEN v_started_at END\n'
      || E'  FROM unnest(v_ids) AS u(id)\n'
      || E'  ON CONFLICT (city_id) DO UPDATE\n'
      || E'    SET completeness_visited_at = excluded.completeness_visited_at,\n'
      || E'        completeness_changed_at = coalesce(excluded.completeness_changed_at, rv.completeness_changed_at);',
      'completeness changed count');

    -- The reported backlog, read through the same effective stamp.
    v_count := pg_temp.segment(v_out, 'SELECT count(*) INTO v_examined',
                               'SELECT count(*) INTO v_examined', ';');
    v_out := pg_temp.patch_once(v_out, v_count,
      replace(pg_temp.eff_arms(v_count, 'completeness_visited_at', 'completeness examined count'),
              E'FROM public.cities c\n',
              E'FROM public.cities c\n  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'),
      'completeness examined count');

    v_out := pg_temp.patch_once(v_out,
      $a$'forced',p_force) WHERE id=v_run_id;$a$,
      $a$'forced',p_force,'batch',v_batch,'cap',v_cap) WHERE id=v_run_id;$a$,
      'completeness summary');
    v_out := pg_temp.patch_once(v_out,
      $a$RETURN jsonb_build_object('rescored',v_changed,'examined',v_examined);$a$,
      $a$RETURN jsonb_build_object('rescored',v_changed,'examined',v_examined,'batch',v_batch);$a$,
      'completeness return');

    if v_out = v_src then
      raise exception 'completeness patch produced an identical body';
    end if;
    execute v_out;
  end if;

  ---------------------------------------------------------------------------------------------
  -- run_city_trust_recompute
  ---------------------------------------------------------------------------------------------
  select pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure)
    into v_src;
  if v_src is null then
    raise exception 'run_city_trust_recompute(boolean) not found';
  end if;

  if position('city_recompute_visits' in v_src) > 0 then
    raise notice 'run_city_trust_recompute already batched; skipping';
  else
    v_out := v_src;
    v_eff := 'greatest(c.last_verified_at, rv.trust_visited_at)';

    v_out := pg_temp.patch_once(v_out,
      E'  v_examined      int := 0;\nBEGIN',
      E'  v_examined      int := 0;\n'
      || E'  v_cap           int := 1500;\n'
      || E'  v_ids           uuid[] := ''{}'';\n'
      || E'  v_batch         int := 0;\nBEGIN',
      'trust declare');

    -- The live scope WHERE with all six arms (fillable-gap, thin-page, ghost-regained included),
    -- moved verbatim into the batch selection.
    v_where := pg_temp.segment(v_out, 'WITH scope AS (',
                               E'    WHERE c.duplicate_of_id IS NULL', E'\n  ),\n  counts AS (');
    if position('FILLABLE-GAP ARM' in v_where) = 0
       or position('THIN-PAGE ARM' in v_where) = 0
       or position('GHOST-REGAINED ARM' in v_where) = 0 then
      raise exception 'trust scope WHERE is missing an arm; refusing to patch';
    end if;
    v_out := pg_temp.patch_once(v_out, v_where, '    WHERE c.id = ANY(v_ids)', 'trust scope where');

    -- The same WHERE with the three base arms and p_force set to false: exactly the rows a
    -- self-closing arm selects. Taken first, uncapped by visit age, so a city that lost or
    -- gained its content is re-classified the same run however deep the backlog is.
    v_armed := v_where;
    v_armed := pg_temp.patch_once(v_armed, 'AND (p_force', 'AND (false', 'armed p_force');
    v_armed := pg_temp.patch_once(v_armed, 'OR c.last_verified_at IS NULL', 'OR false', 'armed null arm');
    v_armed := pg_temp.patch_once(v_armed, 'OR c.updated_at > c.last_verified_at', 'OR false', 'armed updated arm');
    v_armed := pg_temp.patch_once(v_armed, E'OR c.last_verified_at < now() - interval ''30 days''',
                                  'OR false', 'armed 30-day arm');
    if position('last_verified_at' in v_armed) > 0 then
      raise exception 'armed-only WHERE still reads last_verified_at';
    end if;

    v_out := pg_temp.patch_once(v_out, E'  WITH scope AS (',
      format(E'  -- BATCH + VISIT CURSOR (99991797065366), at most v_cap rows.\n'
          || E'  -- 1. Rows a self-closing arm (fillable-gap, thin-page, ghost-regained) selects.\n'
          || E'  SELECT coalesce(array_agg(a.id), ''{}''::uuid[]) INTO v_ids\n'
          || E'  FROM (\n'
          || E'    SELECT c.id\n'
          || E'    FROM public.cities c\n'
          || E'%s\n'
          || E'    ORDER BY c.id\n'
          || E'    LIMIT v_cap\n'
          || E'  ) a;\n\n'
          || E'  -- 2. Fill to v_cap from the base arms, oldest visit first. A row examined and found\n'
          || E'  -- unchanged is stamped in city_recompute_visits and leaves scope until it is updated,\n'
          || E'  -- its completeness changes, or 30 days pass.\n'
          || E'  SELECT v_ids || coalesce(array_agg(b.id), ''{}''::uuid[]) INTO v_ids\n'
          || E'  FROM (\n'
          || E'    SELECT c.id\n'
          || E'    FROM public.cities c\n'
          || E'    LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'
          || E'%s\n'
          || E'      AND c.id <> ALL(v_ids)\n'
          || E'    ORDER BY %s ASC NULLS FIRST, c.id\n'
          || E'    LIMIT greatest(v_cap - cardinality(v_ids), 0)\n'
          || E'  ) b;\n'
          || E'  v_batch := cardinality(v_ids);\n\n'
          || E'  WITH scope AS (',
        v_armed,
        pg_temp.patch_once(
          pg_temp.eff_arms(v_where, 'trust_visited_at', 'trust scope where'),
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days''',
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days'''
          || v_trust_extra,
          'trust 30-day arm'),
        v_eff),
      'trust WITH scope');

    v_out := pg_temp.patch_once(v_out,
      E'  GET DIAGNOSTICS v_changed = ROW_COUNT;',
      E'  GET DIAGNOSTICS v_changed = ROW_COUNT;\n\n'
      || E'  -- VISIT STAMP (99991797065366): every examined row, changed or not.\n'
      || E'  INSERT INTO public.city_recompute_visits AS rv (city_id, trust_visited_at)\n'
      || E'  SELECT u.id, v_started_at FROM unnest(v_ids) AS u(id)\n'
      || E'  ON CONFLICT (city_id) DO UPDATE SET trust_visited_at = excluded.trust_visited_at;',
      'trust row count');

    v_count := pg_temp.segment(v_out, 'SELECT count(*) INTO v_examined',
                               'SELECT count(*) INTO v_examined', ';');
    v_out := pg_temp.patch_once(v_out, v_count,
      replace(
        pg_temp.patch_once(
          pg_temp.eff_arms(v_count, 'trust_visited_at', 'trust examined count'),
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days'')',
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days'''
          || v_trust_extra || ')',
          'trust examined 30-day arm'),
        E'FROM public.cities c\n',
        E'FROM public.cities c\n  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'),
      'trust examined count');

    v_out := pg_temp.patch_once(v_out,
      $a$'forced',p_force) WHERE id=v_run_id;$a$,
      $a$'forced',p_force,'batch',v_batch,'cap',v_cap) WHERE id=v_run_id;$a$,
      'trust summary');
    v_out := pg_temp.patch_once(v_out,
      $a$RETURN jsonb_build_object('rescored',v_changed,'examined',v_examined);$a$,
      $a$RETURN jsonb_build_object('rescored',v_changed,'examined',v_examined,'batch',v_batch);$a$,
      'trust return');

    if v_out = v_src then
      raise exception 'trust patch produced an identical body';
    end if;
    execute v_out;
  end if;
end $patch$;

-- 3. Registry: re-enable both, reset the failure counters, run each twice a day, and move trust
-- out of the 03:2x-03:4x burst. Trust stays after completeness in both cycles.
update public.admin_automations
   set enabled = true,
       consecutive_failures = 0,
       schedule = '53 5,17 * * *'
 where slug = 'city_trust_recompute';

update public.admin_automations
   set schedule = '30 3,15 * * *'
 where slug = 'city_completeness_recompute';

-- Re-enable completeness only if it is on, or was switched off by its own failures (it stood at
-- 2 of 3 on 2026-12-12 and may auto-pause before this merges). A human disable is kept.
update public.admin_automations
   set enabled = true,
       consecutive_failures = 0
 where slug = 'city_completeness_recompute'
   and (enabled or last_run_status in ('auto_paused', 'error'));

-- 4. Cron. rpc automations carry no action.command, so sync_automations_to_cron cannot
-- recreate them; cron.schedule upserts by job name.
select cron.schedule('city_trust_recompute', '53 5,17 * * *',
  $c$SET statement_timeout='300s'; SELECT public.run_city_trust_recompute();$c$);
select cron.schedule('city_completeness_recompute', '30 3,15 * * *',
  $c$SET statement_timeout='300s'; SELECT public.run_city_completeness_recompute();$c$);

-- 5. Postconditions on the END STATE.
do $verify$
declare
  v_def text;
  v_fn  text;
begin
  foreach v_fn in array array['run_city_completeness_recompute', 'run_city_trust_recompute'] loop
    select regexp_replace(pg_get_functiondef(format('public.%I(boolean)', v_fn)::regprocedure),
                          '--[^' || chr(10) || ']*', '', 'g')
      into v_def;
    if position('LIMIT v_cap' in v_def) = 0
       or position('WHERE c.id = ANY(v_ids)' in v_def) = 0
       or position('INSERT INTO public.city_recompute_visits' in v_def) = 0 then
      raise exception '% is not batched (cap / batch scope / visit stamp missing)', v_fn;
    end if;
  end loop;

  -- The trust arms survived the move (keyed on predicate code, not on the comments).
  select regexp_replace(pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure),
                        '--[^' || chr(10) || ']*', '', 'g')
    into v_def;
  if v_def not ilike '%NOT EXISTS (SELECT 1 FROM public.venues v%'
     or v_def not ilike '%LIMIT 5) t) < 5)%'
     or v_def not ilike '%c.shell_status = ''ghost''%EXISTS (SELECT 1 FROM public.venues v%'
     or v_def not ilike '%rv.completeness_changed_at >%' then
    raise exception 'run_city_trust_recompute lost a scope arm in the batch patch';
  end if;

  if has_table_privilege('anon', 'public.city_recompute_visits', 'select')
     or has_table_privilege('authenticated', 'public.city_recompute_visits', 'select') then
    raise exception 'city_recompute_visits is readable by anon/authenticated';
  end if;

  if not exists (select 1 from cron.job where jobname = 'city_trust_recompute' and active
                   and schedule = '53 5,17 * * *' and command ilike '%run_city_trust_recompute()%') then
    raise exception 'city_trust_recompute cron missing';
  end if;
  if not exists (select 1 from cron.job where jobname = 'city_completeness_recompute' and active
                   and schedule = '30 3,15 * * *') then
    raise exception 'city_completeness_recompute cron missing';
  end if;
  -- Only where the registry row exists: the CI replay builds from a schema snapshot with no
  -- admin_automations rows, and the UPDATE above is then correctly a no-op.
  if exists (select 1 from public.admin_automations where slug = 'city_trust_recompute')
     and not exists (select 1 from public.admin_automations
                      where slug = 'city_trust_recompute' and enabled and consecutive_failures = 0) then
    raise exception 'city_trust_recompute not re-enabled';
  end if;
end $verify$;
