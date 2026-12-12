-- Close two gaps the window left in the city recomputes (follow-up to 99991797065203).
--
-- 99991797065203 runs city_completeness_recompute and city_trust_recompute over a moving window
-- of cities by id (1,000 and 500, every two hours). That fixed the timeouts. Two things it did
-- not change:
--
-- 1. THE SCOPE NEVER SHRINKS. Trust stamps last_verified_at only on rows whose score CHANGED, so
--    a row examined and found unchanged stays in scope for ever, and `examined` (the scope still
--    open after a run) stays near 16k. Every window re-scores rows that need nothing.
--    Fix: a visit stamp per job in city_recompute_visits, a side table with no triggers. Every
--    row a run examines is stamped there, changed or not, and the three base arms read
--    eff = greatest(c.last_verified_at, rv.<job>_visited_at). A row then leaves scope until it is
--    updated again or 30 days pass -- the meaning the base arms always had. Writing the stamp to
--    cities instead would fan out through trg_sync_geo_spine and trg_content_revision on every
--    unchanged row.
--
-- 2. THE SELF-CLOSING TRUST ARMS WAIT FOR THE WINDOW. The fillable-gap, thin-page and
--    ghost-regained arms decide seo_indexable and shell_status for a city that lost or gained its
--    content. Under the window they only apply to cities inside it, so such a city waited up to
--    ~3.2 days (one full trust pass) to be unpublished or republished, against the same night
--    before. Fix: rows those arms select are taken on every run regardless of the window. The
--    armed set is the live scope WHERE with the window line removed and p_force and the three
--    base arms set to false, so every arm is kept verbatim. Measured 2026-12-12: 15 fillable-gap,
--    0 thin-page, 7 ghost-regained rows corpus-wide; evaluating the arms over all cities costs
--    ~10s, paid only for cities outside the window.
--
-- One coupling is kept: completeness and trust used to share one scope, so a completeness change
-- was always rescored by trust. With separate visit stamps, completeness records
-- completeness_changed_at on the rows it changed, and trust re-opens a row whose completeness
-- changed after trust's own last visit.
--
-- Each function's scope WHERE (window line included) is READ from pg_get_functiondef and moved
-- into a batch selection that fills v_ids; the scope CTE then reads `WHERE c.id = ANY(v_ids)`.
-- Every anchor must occur exactly once, else the migration aborts. A body already reading
-- city_recompute_visits is left alone. It requires 99991797065203 to have run (window_hi in the
-- body), which the version order guarantees.
--
-- functiondef-assert-ok: both patch blocks read the LIVE body and re-execute it, so its
-- comments must survive; stripping them would drop them from the new definition and could
-- break the anchors. The two guards are code, not comments, in the live bodies: neither
-- function mentions city_recompute_visits anywhere, and window_hi is present with comments
-- stripped (checked on prod 2026-12-12).
--
-- `examined` keeps its meaning (scope still open after the run, now read through eff) and is the
-- number that should fall run over run; `batch` is the rows a run examined, `armed` how many of
-- them came from the self-closing arms outside the window.

create table if not exists public.city_recompute_visits (
  city_id                 uuid primary key references public.cities(id) on delete cascade,
  completeness_visited_at timestamptz,
  completeness_changed_at timestamptz,
  trust_visited_at        timestamptz
);

comment on table public.city_recompute_visits is
  'Per-city visit stamps for run_city_completeness_recompute / run_city_trust_recompute '
  '(99991797076837). Stamped for every row a run examines, changed or not, so the scope drains '
  'without writing cities (which fans out through trg_sync_geo_spine). Written only by the two '
  'SECURITY DEFINER recomputes.';

alter table public.city_recompute_visits enable row level security;
revoke all on table public.city_recompute_visits from public, anon, authenticated;
grant select, insert, update, delete on table public.city_recompute_visits to service_role;

create or replace function pg_temp.patch_once(p_src text, p_old text, p_new text, p_label text)
returns text language plpgsql as $f$
declare
  v_n int;
begin
  v_n := (length(p_src) - length(replace(p_src, p_old, ''))) / nullif(length(p_old), 0);
  if v_n is distinct from 1 then
    raise exception 'city recompute window-gap patch: anchor "%" found % times, expected exactly 1',
      p_label, coalesce(v_n, 0);
  end if;
  return replace(p_src, p_old, p_new);
end $f$;

-- c.last_verified_at -> the effective visit stamp. Exactly the three base arms carry it.
create or replace function pg_temp.eff_arms(p_text text, p_col text, p_label text)
returns text language plpgsql as $f$
declare
  v_n int;
begin
  v_n := (length(p_text) - length(replace(p_text, 'c.last_verified_at', '')))
         / length('c.last_verified_at');
  if v_n <> 3 then
    raise exception 'city recompute window-gap patch: % carries % c.last_verified_at, expected 3',
      p_label, v_n;
  end if;
  return replace(p_text, 'c.last_verified_at',
                 format('greatest(c.last_verified_at, rv.%s)', p_col));
end $f$;

-- From the first p_from at/after p_start to the first p_to after it (p_to excluded).
create or replace function pg_temp.segment(p_src text, p_start text, p_from text, p_to text)
returns text language plpgsql as $f$
declare
  v_tail text;
  v_a int;
  v_b int;
begin
  if strpos(p_src, p_start) = 0 then
    raise exception 'city recompute window-gap patch: segment start "%" not found', p_start;
  end if;
  v_tail := substr(p_src, strpos(p_src, p_start));
  v_a := strpos(v_tail, p_from);
  if v_a = 0 then
    raise exception 'city recompute window-gap patch: segment "%" not found', p_from;
  end if;
  v_b := strpos(substr(v_tail, v_a), p_to);
  if v_b = 0 then
    raise exception 'city recompute window-gap patch: segment end "%" not found', p_to;
  end if;
  return substr(v_tail, v_a, v_b - 1);
end $f$;

do $patch$
declare
  v_src    text;
  v_code   text;   -- v_src with -- comments stripped: the marker checks read this
  v_out    text;
  v_where  text;
  v_armed  text;
  v_count  text;
  v_eff    text;
  v_window constant text := E'      AND (v_lo IS NULL OR c.id > v_lo) AND c.id <= v_hi\n';
  v_trust_extra constant text :=
    E'\n         OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at), ''-infinity''::timestamptz)';
begin
  ---------------------------------------------------------------------------------------------
  -- run_city_completeness_recompute
  ---------------------------------------------------------------------------------------------
  select pg_get_functiondef('public.run_city_completeness_recompute(boolean)'::regprocedure),
         regexp_replace(pg_get_functiondef('public.run_city_completeness_recompute(boolean)'::regprocedure),
                        '--[^' || chr(10) || ']*', '', 'g')
    into v_src, v_code;
  if position('city_recompute_visits' in v_code) > 0 then
    raise notice 'run_city_completeness_recompute already carries visit stamps; left alone';
  else
    if position('window_hi' in v_code) = 0 then
      raise exception 'run_city_completeness_recompute is not windowed; 99991797065203 must run first';
    end if;
    v_out := v_src;
    v_eff := 'greatest(c.last_verified_at, rv.completeness_visited_at)';

    v_out := pg_temp.patch_once(v_out,
      E'  v_hi            uuid;\nBEGIN',
      E'  v_hi            uuid;\n'
      || E'  v_ids           uuid[] := ''{}'';\n'
      || E'  v_changed_ids   uuid[] := ''{}'';\n'
      || E'  v_batch         int := 0;\nBEGIN',
      'completeness declare');

    v_where := pg_temp.segment(v_out, 'WITH scope AS (',
                               E'    WHERE c.duplicate_of_id IS NULL', E'\n  ),\n  upd AS (');
    perform pg_temp.patch_once(v_where, v_window, v_window, 'completeness window line');
    v_out := pg_temp.patch_once(v_out, v_where, '    WHERE c.id = ANY(v_ids)', 'completeness scope where');

    v_out := pg_temp.patch_once(v_out, E'  WITH scope AS (',
      format(E'  -- VISIT CURSOR (99991797076837): the window''s scope rows, read through the visit\n'
          || E'  -- stamp, so a row examined and found unchanged is not examined again until it is\n'
          || E'  -- updated or 30 days pass.\n'
          || E'  SELECT coalesce(array_agg(c.id), ''{}''::uuid[]), count(*)::int INTO v_ids, v_batch\n'
          || E'    FROM public.cities c\n'
          || E'    LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'
          || E'%s;\n\n'
          || E'  WITH scope AS (',
        pg_temp.eff_arms(v_where, 'completeness_visited_at', 'completeness scope where')),
      'completeness WITH scope');

    v_out := pg_temp.patch_once(v_out,
      E'  SELECT count(*) INTO v_changed FROM upd;',
      E'  SELECT count(*), coalesce(array_agg(id), ''{}''::uuid[]) INTO v_changed, v_changed_ids FROM upd;\n\n'
      || E'  -- VISIT STAMP (99991797076837): every examined row, changed or not. No trigger on this\n'
      || E'  -- table, so nothing fans out. completeness_changed_at re-opens the row for trust.\n'
      || E'  INSERT INTO public.city_recompute_visits AS rv\n'
      || E'    (city_id, completeness_visited_at, completeness_changed_at)\n'
      || E'  SELECT u.id, v_started_at, CASE WHEN u.id = ANY(v_changed_ids) THEN v_started_at END\n'
      || E'  FROM unnest(v_ids) AS u(id)\n'
      || E'  ON CONFLICT (city_id) DO UPDATE\n'
      || E'    SET completeness_visited_at = excluded.completeness_visited_at,\n'
      || E'        completeness_changed_at = coalesce(excluded.completeness_changed_at, rv.completeness_changed_at);',
      'completeness changed count');

    v_count := pg_temp.segment(v_out, 'SELECT count(*) INTO v_examined',
                               'SELECT count(*) INTO v_examined', ';');
    v_out := pg_temp.patch_once(v_out, v_count,
      replace(pg_temp.eff_arms(v_count, 'completeness_visited_at', 'completeness examined count'),
              E'FROM public.cities c\n',
              E'FROM public.cities c\n  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'),
      'completeness examined count');

    v_out := pg_temp.patch_once(v_out,
      $a$'window_hi',v_hi) WHERE id=v_run_id;$a$,
      $a$'window_hi',v_hi,'batch',v_batch) WHERE id=v_run_id;$a$,
      'completeness summary');

    if v_out = v_src then
      raise exception 'completeness patch produced an identical body';
    end if;
    execute v_out;
  end if;

  ---------------------------------------------------------------------------------------------
  -- run_city_trust_recompute
  ---------------------------------------------------------------------------------------------
  select pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure),
         regexp_replace(pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure),
                        '--[^' || chr(10) || ']*', '', 'g')
    into v_src, v_code;
  if position('city_recompute_visits' in v_code) > 0 then
    raise notice 'run_city_trust_recompute already carries visit stamps; left alone';
  else
    if position('window_hi' in v_code) = 0 then
      raise exception 'run_city_trust_recompute is not windowed; 99991797065203 must run first';
    end if;
    v_out := v_src;
    v_eff := 'greatest(c.last_verified_at, rv.trust_visited_at)';

    v_out := pg_temp.patch_once(v_out,
      E'  v_hi            uuid;\nBEGIN',
      E'  v_hi            uuid;\n'
      || E'  v_ids           uuid[] := ''{}'';\n'
      || E'  v_armed_n       int := 0;\n'
      || E'  v_batch         int := 0;\nBEGIN',
      'trust declare');

    v_where := pg_temp.segment(v_out, 'WITH scope AS (',
                               E'    WHERE c.duplicate_of_id IS NULL', E'\n  ),\n  counts AS (');
    if position('FILLABLE-GAP ARM' in v_where) = 0
       or position('THIN-PAGE ARM' in v_where) = 0
       or position('GHOST-REGAINED ARM' in v_where) = 0 then
      raise exception 'trust scope WHERE is missing an arm; refusing to patch';
    end if;
    v_out := pg_temp.patch_once(v_out, v_where, '    WHERE c.id = ANY(v_ids)', 'trust scope where');

    -- Armed-only: no window, p_force and the three base arms set to false.
    v_armed := pg_temp.patch_once(v_where, v_window, '', 'armed window line');
    v_armed := pg_temp.patch_once(v_armed, 'AND (p_force', 'AND (false', 'armed p_force');
    v_armed := pg_temp.patch_once(v_armed, 'OR c.last_verified_at IS NULL', 'OR false', 'armed null arm');
    v_armed := pg_temp.patch_once(v_armed, 'OR c.updated_at > c.last_verified_at', 'OR false', 'armed updated arm');
    v_armed := pg_temp.patch_once(v_armed, E'OR c.last_verified_at < now() - interval ''30 days''',
                                  'OR false', 'armed 30-day arm');
    if position('last_verified_at' in v_armed) > 0 or position('v_hi' in v_armed) > 0 then
      raise exception 'armed-only WHERE still reads a base arm or the window';
    end if;

    v_out := pg_temp.patch_once(v_out, E'  WITH scope AS (',
      format(E'  -- 1. Rows a self-closing arm (fillable-gap, thin-page, ghost-regained) selects,\n'
          || E'  --    anywhere in the table (99991797076837): these decide seo_indexable and\n'
          || E'  --    shell_status and must not wait for the window.\n'
          || E'  SELECT coalesce(array_agg(c.id), ''{}''::uuid[]) INTO v_ids\n'
          || E'    FROM public.cities c\n'
          || E'%s;\n'
          || E'  v_armed_n := cardinality(v_ids);\n\n'
          || E'  -- 2. The window''s scope rows, read through the visit stamp: a row examined and\n'
          || E'  --    found unchanged is not examined again until it is updated, its completeness\n'
          || E'  --    changes, or 30 days pass.\n'
          || E'  SELECT v_ids || coalesce(array_agg(c.id), ''{}''::uuid[]) INTO v_ids\n'
          || E'    FROM public.cities c\n'
          || E'    LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id\n'
          || E'%s\n'
          || E'      AND c.id <> ALL(v_ids);\n'
          || E'  v_batch := cardinality(v_ids);\n\n'
          || E'  WITH scope AS (',
        v_armed,
        pg_temp.patch_once(
          pg_temp.eff_arms(v_where, 'trust_visited_at', 'trust scope where'),
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days''',
          E'OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval ''30 days'''
          || v_trust_extra,
          'trust 30-day arm')),
      'trust WITH scope');

    v_out := pg_temp.patch_once(v_out,
      E'  GET DIAGNOSTICS v_changed = ROW_COUNT;',
      E'  GET DIAGNOSTICS v_changed = ROW_COUNT;\n\n'
      || E'  -- VISIT STAMP (99991797076837): every examined row, changed or not.\n'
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
      $a$'window_hi',v_hi) WHERE id=v_run_id;$a$,
      $a$'window_hi',v_hi,'batch',v_batch,'armed',v_armed_n) WHERE id=v_run_id;$a$,
      'trust summary');

    if v_out = v_src then
      raise exception 'trust patch produced an identical body';
    end if;
    execute v_out;
  end if;
end $patch$;

-- SENTINEL. city_recompute_signals() is read by check-pipeline-health.mjs. Per job: whether the
-- body still carries the visit stamp (and, for trust, the always-on self-closing arms), the last
-- successful run, error runs in 24h, and `examined` now against the newest successful run at
-- least 24h older -- the drain trend. Plus ghost_with_content: ghost cities that already had a
-- live venue or event when the last successful trust run started, i.e. the ghost-regained arm
-- should have republished them. The fillable-gap side (published but empty) is already watched by
-- city_publication_signals.empty_published_stale. Measured 2026-12-12 before this change: 7.

create or replace function public.city_recompute_signals()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $fn$
  with jobs as (
    select a.slug, a.id, a.enabled,
           case a.slug when 'city_completeness_recompute' then 'run_city_completeness_recompute'
                       else 'run_city_trust_recompute' end as fn
      from public.admin_automations a
     where a.slug in ('city_completeness_recompute', 'city_trust_recompute')
  ),
  per_job as (
    select j.slug,
           j.enabled,
           (select position('city_recompute_visits' in regexp_replace(p.prosrc, '--[^' || chr(10) || ']*', '', 'g')) > 0
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = j.fn) as has_visit_stamp,
           (select position('v_armed_n' in regexp_replace(p.prosrc, '--[^' || chr(10) || ']*', '', 'g')) > 0
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = j.fn) as has_armed,
           last_ok.started_at as last_success_at,
           (last_ok.summary ->> 'examined')::int as examined_now,
           (last_ok.summary ->> 'batch')::int as last_batch,
           (last_ok.summary ->> 'armed')::int as last_armed,
           (select (r.summary ->> 'examined')::int
              from public.admin_automation_runs r
             where r.automation_id = j.id and r.status = 'success' and r.summary ? 'examined'
               and r.started_at <= coalesce(last_ok.started_at, now()) - interval '24 hours'
             order by r.started_at desc limit 1) as examined_24h_before,
           (select count(*) from public.admin_automation_runs r
             where r.automation_id = j.id and r.status = 'error'
               and r.started_at > now() - interval '24 hours') as errors_24h
      from jobs j
      left join lateral (
        select r.started_at, r.summary
          from public.admin_automation_runs r
         where r.automation_id = j.id and r.status = 'success' and r.summary ? 'examined'
         order by r.started_at desc limit 1
      ) last_ok on true
  ),
  trust_ref as (
    select last_success_at as at from per_job where slug = 'city_trust_recompute'
  )
  select jsonb_build_object(
    'probe_ok', true,
    'jobs', coalesce((select jsonb_object_agg(slug, to_jsonb(per_job) - 'slug') from per_job), '{}'::jsonb),
    'ghost_with_content',
      (select count(*) from public.cities c, trust_ref t
        where t.at is not null
          and c.duplicate_of_id is null and c.shell_status = 'ghost'
          and coalesce(c.enrichment_status -> 'disposition' ->> 'state', '') <> 'not_a_city'
          and (exists (select 1 from public.venues v
                        where v.city_id = c.id and v.duplicate_of_id is null and v.updated_at < t.at)
            or exists (select 1 from public.events e
                        where e.city_id = c.id and e.duplicate_of_id is null and e.updated_at < t.at))),
    'ghost_reference_at', (select at from trust_ref)
  );
$fn$;

comment on function public.city_recompute_signals() is
  'Health of the windowed city recomputes (99991797076837): per-job cadence, errors, examined '
  'trend and patch markers, plus ghost cities a trust run should already have republished.';

revoke all on function public.city_recompute_signals() from public, anon, authenticated;
grant execute on function public.city_recompute_signals() to service_role;

-- Postconditions on the END STATE.
do $verify$
declare
  v_def text;
  v_fn  text;
begin
  foreach v_fn in array array['run_city_completeness_recompute', 'run_city_trust_recompute'] loop
    select regexp_replace(pg_get_functiondef(format('public.%I(boolean)', v_fn)::regprocedure),
                          '--[^' || chr(10) || ']*', '', 'g')
      into v_def;
    if position('WHERE c.id = ANY(v_ids)' in v_def) = 0
       or position('INSERT INTO public.city_recompute_visits' in v_def) = 0
       or position('c.id <= v_hi' in v_def) = 0
       or position($q$'window_hi',v_hi$q$ in v_def) = 0 then
      raise exception '% lost its window or its visit stamp', v_fn;
    end if;
  end loop;

  select regexp_replace(pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure),
                        '--[^' || chr(10) || ']*', '', 'g')
    into v_def;
  if v_def not ilike '%NOT EXISTS (SELECT 1 FROM public.venues v%'
     or v_def not ilike '%LIMIT 5) t) < 5)%'
     or v_def not ilike '%c.shell_status = ''ghost''%EXISTS (SELECT 1 FROM public.venues v%'
     or v_def not ilike '%rv.completeness_changed_at >%'
     or v_def not ilike '%v_armed_n := cardinality(v_ids)%' then
    raise exception 'run_city_trust_recompute lost a scope arm in the window-gap patch';
  end if;

  if has_table_privilege('anon', 'public.city_recompute_visits', 'select')
     or has_table_privilege('authenticated', 'public.city_recompute_visits', 'select') then
    raise exception 'city_recompute_visits is readable by anon/authenticated';
  end if;
  if has_function_privilege('anon', 'public.city_recompute_signals()', 'execute')
     or has_function_privilege('authenticated', 'public.city_recompute_signals()', 'execute') then
    raise exception 'city_recompute_signals is executable by anon/authenticated';
  end if;
  if (public.city_recompute_signals() ->> 'probe_ok')::boolean is not true then
    raise exception 'city_recompute_signals did not return probe_ok';
  end if;
end $verify$;
