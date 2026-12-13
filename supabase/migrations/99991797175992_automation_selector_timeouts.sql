-- Failing automations: selector queries that cannot finish inside the 8 s
-- service_role statement timeout, plus pg_cron start-up collisions.
--
-- Every HTTP 500 below was read from function_logs, not inferred. Each one is
-- the function's OWN first query timing out, not an upstream:
--
--   existence_deep_probe      "venues selector: canceling statement due to statement timeout"
--   existence_external_osm    "selector: ... statement timeout"   (same venues selector)
--   classify_new_content_*    "load marketplace|personalities: ... statement timeout"
--   marketplace_relevance_rescore_weekly  "load: ... statement timeout"
--   marketplace_description_enhance       claim -> marketplace_enhance_refill timed out
--   social_card_refresh       "seed rpc: ... statement timeout"
--
-- Measured on prod 2026-12-13 (daytime, so the nightly numbers are worse):
--
--   venues_due_for_existence_check(40)      13.3 s  -> never-checked walk 0.31 s
--   backfill-llm-enrich load                full scan of each table for 0 rows
--   rescore load (order by classified_at)    3.5 s  (sorts 52k rows)
--   marketplace_enhance_refill pool          5.7 s  (walks 8.5k processed rows by id)
--   seed_social_profiles scan               17.9 s  (seven full table scans)
--
-- 1. The venue existence selector takes never-checked venues first with an
--    id-ordered walk that stops at p_limit (28k of 47k eligible venues have no
--    signal, so 40 are found within ~70 rows), and only then falls back to the
--    old aggregate over venues already checked. Result order is unchanged:
--    never_checked, then dead_signal, then oldest. A FOR loop keeps the plan
--    fast-start regardless of the planner's estimate.
--    ponytail: the fallback aggregate is still O(signals); it runs only once
--    fewer than p_limit never-checked venues remain.
--    NOT done for marketplace_due_for_existence_check: only 1,363 of ~62k
--    listings are unchecked, so the same walk measured 6.8 s (heap reads of a
--    249 MB table). It needs a per-listing check state, not a rewrite.
--
-- 2. Partial indexes make each work list O(limit): unclassified listings and
--    personalities (0 rows today, so these indexes are empty), the rescore order
--    on classified_at, and the description-enhance eligibility predicate (copied
--    verbatim from marketplace_enhance_refill so the planner can match it).
--
-- 3. social-card-refresh stops seeding inside the HTTP call. Seeding moves to a
--    pure-SQL cron (social_profiles_seed), which runs under pg_cron's 120 s
--    limit instead of 8 s. The edge job keeps resolving pending profiles.
--
-- 4. backfill-cities-images (:45), existence_deep_probe and
--    marketplace_relevance_rescore_weekly (both 02:20) move off the two minutes
--    where ~45-52 cron jobs fire at once. cron.job_run_details shows 8-13
--    "job startup timeout" rows at exactly those minutes every night against
--    ~22 jobs a minute elsewhere; backfill-cities-images had 0 successful starts
--    in 7 days.
--
-- 5. Auto-paused rows whose cause is fixed here or in the same PR's edge code
--    are re-enabled: existence_external_osm (selector), venue_accessibility_osm
--    (an Overpass HTML error page was classified as a deterministic failure),
--    marketplace_description_enhance (refill walk + one failed item failed the
--    run). Left paused on purpose: city_alias_harvest, city_factual_sparql,
--    event_agentic_enrich, marketplace_image_optimize — their selectors are
--    still over budget (see the PR).

-- ── 1. venue existence selector ──────────────────────────────────────────────────

create or replace function public.venues_due_for_existence_check(p_limit integer default 50)
returns table(id uuid, website text, latitude numeric, longitude numeric, check_reason text)
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lim int := greatest(1, least(p_limit, 1000));
  v_got int := 0;
  r record;
begin
  for r in
    select v.id, v.website, v.latitude, v.longitude
      from public.venues v
     where v.closed_at is null and v.duplicate_of_id is null
       and (v.website is not null or (v.latitude is not null and v.longitude is not null))
     order by v.id
  loop
    continue when exists (select 1 from public.entity_existence_signals s
                           where s.entity_type = 'venue' and s.entity_id = r.id);
    id := r.id; website := r.website; latitude := r.latitude; longitude := r.longitude;
    check_reason := 'never_checked';
    return next;
    v_got := v_got + 1;
    exit when v_got >= v_lim;
  end loop;
  if v_got >= v_lim then return; end if;

  return query
  with last_chk as (
    select s.entity_id, max(s.observed_at) seen, bool_or(s.verdict in ('dead','dying')) has_dead
      from public.entity_existence_signals s where s.entity_type = 'venue' group by s.entity_id
  )
  select v.id, v.website, v.latitude, v.longitude,
         case when lc.has_dead then 'dead_signal' else 'oldest' end
    from public.venues v
    join last_chk lc on lc.entity_id = v.id
   where v.closed_at is null and v.duplicate_of_id is null
     and (v.website is not null or (v.latitude is not null and v.longitude is not null))
   order by (not coalesce(lc.has_dead, false)), lc.seen asc
   limit v_lim - v_got;
end;
$function$;

-- ── 2. work-list indexes ────────────────────────────────────────────────────
-- Same retry shape as 99991797076843: a short lock_timeout so the SHARE lock
-- never queues every writer behind a long transaction.

do $mig$
declare
  v_attempt int;
  v_sql text;
begin
  foreach v_sql in array array[
    $i$create index if not exists marketplace_listings_unclassified_idx
         on public.marketplace_listings (id)
         where classified_at is null and duplicate_of_id is null$i$,
    $i$create index if not exists personalities_unclassified_idx
         on public.personalities (id)
         where classified_at is null and duplicate_of_id is null$i$,
    $i$create index if not exists marketplace_listings_rescore_due_idx
         on public.marketplace_listings (classified_at asc nulls first)
         where status = 'active' and title is not null$i$,
    $i$create index if not exists marketplace_listings_enhance_due_idx
         on public.marketplace_listings (id)
         where status='active' AND (
           (length(coalesce(btrim(description),''))<=20 AND NOT(coalesce(description_i18n,'{}'::jsonb) ? '_recovery_checked_at'))
           OR (length(coalesce(btrim(description),''))>20 AND NOT(coalesce(description_i18n,'{}'::jsonb) ? '_enhanced_at')))$i$
  ] loop
    v_attempt := 0;
    loop
      v_attempt := v_attempt + 1;
      begin
        set local lock_timeout = '2s';
        execute v_sql;
        exit;
      exception when lock_not_available then
        if v_attempt >= 20 then raise; end if;
        perform pg_sleep(2);
      end;
    end loop;
  end loop;
  -- The registry and cron writes below must not inherit the 2 s lock budget:
  -- a lost race there would abort db push for every queued migration.
  perform set_config('lock_timeout', '0', true);
end
$mig$;

-- ── 3 + 4. registry: seeding out of the HTTP job, schedules off peak minutes ─

do $reg$
declare
  r record;
  v_job bigint;
begin
  perform set_config('app.automation_state_reason',
    'selector timeouts and cron start-up collisions (99991797175992)', true);

  -- jsonb_set(create_missing) only creates the LAST path element, so a row whose
  -- job carries no body would be left untouched. Build the body explicitly, and
  -- only on a row that runs on the job runtime (a database without that adoption,
  -- such as the CI snapshot, has no HTTP job to change).
  update public.admin_automations
     set action = jsonb_set(action, '{job,body}',
           coalesce(action#>'{job,body}', '{}'::jsonb) || '{"mode":"resolve"}'::jsonb)
   where slug = 'social_card_refresh'
     and jsonb_typeof(action->'job') = 'object';

  insert into public.admin_automations
    (name, slug, description, action, trigger, schedule, enabled, managed_by, can_run_now, can_dry_run)
  values ('Social profile seed', 'social_profiles_seed',
    'Seeds pending social_profiles from entity social links. Pure SQL: the scan needs '
    || 'more than the 8 s an HTTP caller gets; social_card_refresh resolves the rows.',
    jsonb_build_object('type','cron','command','select public.seed_social_profiles();',
      'jobname','social_profiles_seed'),
    jsonb_build_object('type','schedule'), '38 11 * * *', true, 'system', false, false)
  on conflict (slug) do update set action = excluded.action, schedule = excluded.schedule,
    description = excluded.description, enabled = true;

  update public.admin_automations set schedule = '47 4 * * *' where slug = 'backfill-cities-images';
  update public.admin_automations set schedule = '23 2 * * *' where slug = 'existence_deep_probe';
  update public.admin_automations set schedule = '27 2 * * *' where slug = 'marketplace_relevance_rescore_weekly';

  for r in
    select a.slug, a.schedule, coalesce(a.action->>'jobname', a.slug) as jobname,
           public.admin_automation_effective_command(a.slug, a.action->>'command') as cmd
      from public.admin_automations a
     where a.slug in ('social_profiles_seed', 'backfill-cities-images',
                      'existence_deep_probe', 'marketplace_relevance_rescore_weekly')
  loop
    select jobid into v_job from cron.job where jobname = r.jobname;
    if v_job is null then
      perform cron.schedule(r.jobname, r.schedule, r.cmd);
    else
      perform cron.alter_job(v_job, schedule => r.schedule);
    end if;
  end loop;
end
$reg$;

-- ── 5. re-enable what this change fixes ─────────────────────────────────────

do $reenable$
declare
  r     record;
  v_job bigint;
  v_cmd text;
begin
  perform set_config('app.automation_state_reason',
    'cause fixed in 99991797175992 and its edge code; re-enabled', true);

  for r in
    select a.slug, a.schedule, coalesce(a.action->>'jobname', a.slug) as jobname,
           a.action->>'command' as command
      from public.admin_automations a
     where a.slug in ('existence_external_osm', 'venue_accessibility_osm',
                      'marketplace_description_enhance')
  loop
    update public.admin_automations
       set enabled = true, consecutive_failures = 0, consecutive_partials = 0
     where slug = r.slug;

    v_cmd := public.admin_automation_effective_command(r.slug, r.command);
    if v_cmd is null then
      raise exception '% has no command to schedule', r.slug;
    end if;

    select jobid into v_job from cron.job where jobname = r.jobname;
    if v_job is null then
      perform cron.schedule(r.jobname, r.schedule, v_cmd);
    else
      perform cron.alter_job(v_job, schedule => r.schedule, command => v_cmd, active => true);
    end if;
  end loop;
end
$reenable$;

do $verify$
declare
  v_bad text;
begin
  select string_agg(a.slug || '(' || coalesce(j.schedule, 'no cron') || ')', ', ') into v_bad
    from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
   where a.slug in ('existence_external_osm', 'venue_accessibility_osm',
                    'marketplace_description_enhance', 'social_profiles_seed',
                    'backfill-cities-images', 'existence_deep_probe',
                    'marketplace_relevance_rescore_weekly', 'social_card_refresh')
     and (not a.enabled or j.jobid is null or not j.active or j.schedule <> a.schedule);
  if v_bad is not null then
    raise exception 'automations not enabled and scheduled as registered: %', v_bad;
  end if;

  if exists (select 1 from public.admin_automations
              where slug = 'social_card_refresh'
                and jsonb_typeof(action->'job') = 'object'
                and action#>>'{job,body,mode}' is distinct from 'resolve') then
    raise exception 'social_card_refresh still seeds inside the HTTP job';
  end if;

  if (select count(*) from pg_indexes where schemaname = 'public' and indexname in (
        'marketplace_listings_unclassified_idx', 'personalities_unclassified_idx',
        'marketplace_listings_rescore_due_idx', 'marketplace_listings_enhance_due_idx')) <> 4 then
    raise exception 'work-list indexes missing';
  end if;

  -- Every eligible venue is either never checked or carries a signal, so the
  -- function must return rows whenever one exists (an empty database passes).
  if exists (select 1 from public.venues v
              where v.closed_at is null and v.duplicate_of_id is null
                and (v.website is not null or (v.latitude is not null and v.longitude is not null)))
     and (select count(*) from public.venues_due_for_existence_check(5)) = 0 then
    raise exception 'venues_due_for_existence_check returned nothing';
  end if;
end
$verify$;
