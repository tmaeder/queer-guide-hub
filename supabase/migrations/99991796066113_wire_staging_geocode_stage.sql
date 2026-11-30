-- 99991796066113_wire_staging_geocode_stage.sql
--
-- WIRE `pipeline-geocode` INTO THE RECURRING ENGINE, AND MEASURE THE STAGING
-- GEO GAP THAT WAS PREVIOUSLY UNMEASURABLE.
--
-- WHY. On 2026-10-04 the governance review queue (`/admin/governance?mode=
-- triage`) held 66 open items — the ENTIRE inbox, every other one of the 17
-- registered queues at 0 — and 65 of them were venues and events whose
-- geographic fields were empty while the inputs to derive them sat on the same
-- row. `Bahnhöfli` carried coordinates and a street address and was flagged
-- `W_NO_COUNTRY`; `Europa Park Rust` carried postcode 77977 (Germany) and was
-- flagged `W_NO_COUNTRY`; the 18 Amsterdam events carried city + country +
-- timezone + a full street address and were flagged `W_NO_GEO`.
--
-- `pipeline-validate` routes a row to a human at `warnings.length >= 3`
-- (warnReview, unweighted), so a mechanically-derivable gap cost exactly as
-- much as a real one.
--
-- `supabase/functions/pipeline-geocode/` ALREADY EXISTED to fill exactly this,
-- selected `disposition='pending'` (which all 66 rows were), was idempotent,
-- and had NEVER BEEN INVOKED BY ANY CRON. It appeared only as a node in the
-- manual `events-ingestion-bulletproof` Builder DAG; `venue-ingestion-unified`
-- has no geocode node at all. Measured 7,810 staging rows carried a geo warning
-- since July, so this is throughput that was never connected, not a new idea.
--
-- WHAT THIS FILE DOES
--   1. Registers `staging_geocode` in `admin_automations` and schedules it.
--   2. Adds a `staging` arm to `geo_address_gap_counts()` so the gap is visible
--      instead of being unmeasurable.
--
-- WHAT IT DELIBERATELY DOES NOT DO
--   * No one-shot backfill statement. The function is the only thing that may
--     write `normalized_data`, it is idempotent, and it carries the
--     human-decision guard; duplicating its merge rules in SQL is a second
--     writer that would drift. The existing 65 rows are drained by invoking the
--     function with an explicit `staging_ids` list, which is an operator action
--     with a dry run, not a migration side effect.
--   * No change to `warnReview` or to any warning code. The threshold is not
--     the defect.
--
-- SCHEDULE. Minute 2 is before every per-family validate drain —
-- `mp_drain_validate` :05, `ev_drain_validate` :07, `vn_drain_validate` :09,
-- `city_drain_validate` :09. Ordering matters because a row validated
-- un-geocoded keeps warnings it no longer deserves; the function additionally
-- resets `ai_validation_status` to 'pending' when it fills an already-judged row
-- that NO HUMAN has decided (`reviewed_by IS NULL`), so a row that slips between
-- two ticks self-heals rather than sticking.
--
-- BATCH 25 matches `geo_address_drain`, the other Photon consumer. The function
-- paces at 1100 ms per call, so 25 rows is ~28 s against the 120 s timeout.
--
-- AUTH follows the sibling `pipeline-*` drains exactly: a `legacy_anon_key`
-- bearer PLUS `x-internal-secret`, both from the vault. `pipeline-geocode` gates
-- on `requireInternalOrAdmin`, which accepts the internal secret; a
-- service-role bearer alone would also pass but no other pipeline cron is
-- written that way and diverging here is how a 401 gets discovered in
-- production.

begin;

-- ---------------------------------------------------------------------------
-- 1. Registry row. The registry is canonical: `action.command` keeps the
--    readable raw `net.http_post` and `admin_automation_effective_command()`
--    derives the run-tracked form that pg_cron actually runs, which
--    `sync_automations_to_cron()`'s command-drift branch applies. Storing the
--    wrapped form here would be re-wrapped by the next reconciler pass.
-- ---------------------------------------------------------------------------
-- `name`, `trigger` and `managed_by` are all NOT NULL; `trigger` has no default
-- at all. Shapes copied from the sibling `geo_address_drain` / `ev_drain_*` rows
-- rather than guessed — `managed_by='system'` is what keeps this out of the
-- user-editable set, and `{"type":"schedule"}` is what every cron row carries.
insert into public.admin_automations
  (slug, name, managed_by, trigger, description, action, schedule, enabled, conditions)
values (
  'staging_geocode',
  'staging_geocode',
  'system',
  '{"type":"schedule"}'::jsonb,
  'Fills coordinates, country, postal code and state on pending ingestion_staging '
  || 'rows from Photon, before pipeline-validate counts warnings. Fill-only; '
  || 'refuses an uncorroborated hit rather than guessing.',
  jsonb_build_object(
    'type', 'cron',
    'command',
    $cmd$
  SELECT net.http_post(
    url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/pipeline-geocode',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'legacy_anon_key'),
      'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')
    ),
    body := '{"batch_size":25}'::jsonb,
    timeout_milliseconds := 120000
  );
$cmd$
  ),
  '2 * * * *',
  true,
  '[]'::jsonb
)
on conflict (slug) do update
  set action      = excluded.action,
      schedule    = excluded.schedule,
      description = excluded.description,
      enabled     = true;

-- pg_cron side, scheduled with the EFFECTIVE command so the run-tracking
-- wrapper (`admin_automation_run_begin` + `automation_http_post`) is present
-- from the first firing. A raw `net.http_post` yields a job that works and
-- records no runs — it reads as healthy while being invisible to auto-pause.
do $$
declare v_cmd text;
begin
  select public.admin_automation_effective_command(
           'staging_geocode',
           (select action->>'command' from public.admin_automations where slug = 'staging_geocode')
         ) into v_cmd;
  if v_cmd is null or btrim(v_cmd) = '' then
    raise exception 'staging_geocode: effective command resolved empty — refusing to schedule an inert job';
  end if;
  perform cron.unschedule('staging_geocode')
  where exists (select 1 from cron.job where jobname = 'staging_geocode');
  perform cron.schedule('staging_geocode', '2 * * * *', v_cmd);
end $$;

-- ---------------------------------------------------------------------------
-- 2. Make the staging gap measurable.
--
--    `geo_address_gap_counts()` counts only committed tables, and
--    `ingestion_staging` appeared NOWHERE in it — so this entire defect was
--    invisible to the operator panel for its whole life. The new `staging` key
--    reports the COHORT SIZE FIRST, because zero gaps over an empty queue and a
--    genuinely clean queue return the same reassuring zero.
--
--    Patched via `pg_get_functiondef` rather than restated: this body has been
--    redefined by several migrations and the newest repo copy is not
--    necessarily the live one, so rebuilding it from a file would silently
--    revert whichever changes landed in between.
-- ---------------------------------------------------------------------------
do $$
declare
  v_src text;
  v_anchor text := '''queue'',(';
begin
  select pg_get_functiondef(p.oid) into v_src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  -- The body lives in api_private since the definer split; public.geo_address_gap_counts()
  -- is a one-line wrapper over it, so the arm is added where the body is.
  where n.nspname = 'api_private' and p.proname = 'geo_address_gap_counts';

  if v_src is null then
    raise exception 'geo_address_gap_counts() not found — cannot add the staging arm';
  end if;
  if position('''staging''' in v_src) > 0 then
    raise notice 'geo_address_gap_counts() already carries a staging arm; leaving it alone';
    return;
  end if;
  if position(v_anchor in v_src) = 0 then
    raise exception 'geo_address_gap_counts(): anchor % not found — body shape changed, patch by hand', v_anchor;
  end if;

  v_src := replace(v_src, v_anchor,
    $new$'staging',(
      select jsonb_build_object(
        'pending',count(*),
        'missing_coords',count(*) filter(
          where (s.normalized_data->'location'->>'lat') is null
             or (s.normalized_data->'location'->>'lng') is null),
        'missing_country',count(*) filter(
          where coalesce(nullif(btrim(s.normalized_data->'location'->>'country'),''),
                         nullif(btrim(s.normalized_data->'location'->>'country_code'),'')) is null),
        'missing_postal',count(*) filter(
          where nullif(btrim(s.normalized_data->'location'->>'postal_code'),'') is null),
        'missing_state',count(*) filter(
          where nullif(btrim(s.normalized_data->'location'->>'state'),'') is null),
        'pending_review_with_gap',count(*) filter(
          where s.review_status='pending_review'
            and ((s.normalized_data->'location'->>'lat') is null
                 or coalesce(nullif(btrim(s.normalized_data->'location'->>'country'),''),
                             nullif(btrim(s.normalized_data->'location'->>'country_code'),'')) is null))
      )
      from public.ingestion_staging s
      where s.disposition='pending'
        and s.normalized_data is not null
        and s.entity_type in ('venue','event','stay')
    ),
    'queue',($new$);

  execute v_src;
end $$;

-- ---------------------------------------------------------------------------
-- Postconditions. Assert the REACHED STATE, not the statements above —
-- `on conflict do update` is idempotent and proves nothing on a re-run.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_enabled boolean;
  v_cmd text;
  v_sched text;
  v_gaps jsonb;
  v_bad int;
begin
  -- P1: the registry row exists, is enabled, and calls the right function.
  select enabled, action->>'command' into v_enabled, v_cmd
  from public.admin_automations where slug = 'staging_geocode';
  if v_enabled is distinct from true then
    raise exception 'P1 failed: staging_geocode is not enabled';
  end if;
  if v_cmd is null or position('pipeline-geocode' in v_cmd) = 0 then
    raise exception 'P1 failed: staging_geocode command does not call pipeline-geocode';
  end if;
  -- It must carry BOTH credentials the sibling drains use; an anon bearer alone
  -- is a 401 against requireInternalOrAdmin.
  if position('internal_invoke_secret' in v_cmd) = 0 then
    raise exception 'P1 failed: staging_geocode command has no x-internal-secret — it would 401';
  end if;

  -- P2: the live cron exists, on the scheduled minute, and is RUN-TRACKED.
  select schedule, command into v_sched, v_cmd from cron.job where jobname = 'staging_geocode';
  if v_sched is null then
    raise exception 'P2 failed: no cron.job named staging_geocode';
  end if;
  if v_sched <> '2 * * * *' then
    raise exception 'P2 failed: staging_geocode schedule is %, expected 2 * * * *', v_sched;
  end if;
  if position('admin_automation_run_begin' in v_cmd) = 0
     or position('automation_http_post' in v_cmd) = 0 then
    raise exception 'P2 failed: staging_geocode cron is not run-tracked: %', left(v_cmd, 200);
  end if;

  -- P3: it fires BEFORE every active validate drain, which is the whole point
  -- of the minute chosen. Derived from cron.job rather than hardcoded, so a
  -- later reschedule of a sibling breaks this instead of silently reordering.
  select count(*) into v_bad
  from cron.job
  where jobname like '%\_drain\_validate' escape '\'
    and active
    and split_part(schedule, ' ', 1) ~ '^[0-9]+$'
    and split_part(schedule, ' ', 1)::int <= 2;
  if v_bad <> 0 then
    raise exception
      'P3 failed: % validate drain(s) run at or before minute 2, so rows would be validated un-geocoded', v_bad;
  end if;

  -- P4: the sentinel reports the staging cohort, and reports its SIZE.
  v_gaps := public.geo_address_gap_counts();
  if not (v_gaps ? 'staging') then
    raise exception 'P4 failed: geo_address_gap_counts() has no staging key';
  end if;
  if not (v_gaps->'staging' ? 'pending') then
    raise exception 'P4 failed: staging arm reports no cohort size — a zero would be unreadable';
  end if;
  if not (v_gaps->'staging' ? 'pending_review_with_gap') then
    raise exception 'P4 failed: staging arm does not report the review-queue-visible gap';
  end if;
  -- Every pre-existing arm must survive the patch.
  if not (v_gaps ? 'venues' and v_gaps ? 'events' and v_gaps ? 'hotels'
          and v_gaps ? 'organizations' and v_gaps ? 'cities' and v_gaps ? 'queue') then
    raise exception 'P4 failed: patch dropped an existing arm of geo_address_gap_counts()';
  end if;

  raise notice 'staging_geocode wired; staging gap = %', v_gaps->'staging';
end $verify$;

commit;
