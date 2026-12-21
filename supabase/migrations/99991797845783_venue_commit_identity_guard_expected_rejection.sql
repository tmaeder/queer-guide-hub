-- A venue the identity guard refuses is a rejection, not a commit failure.
--
-- venue_ingestion_queue auto-paused on 2026-12-20 21:30 after three cohorts
-- in a row each held a lavenderatlas venue ("Dark Room", "R'Peet", "Secret
-- Encounter") that already exists. The write guard from
-- 20261211193750_duplicate_write_identity_guards raised unique_violation
-- 'Matching content already exists', commit_venue_staging_batch did what the
-- design asks (disposition='rejected', reason on the row), and then logged the
-- ingestion_event without expected_rejection. run_ingestion_domain_sql_stage
-- counts every commit error whose expected_rejection is not true as
-- items_failed, the worker treats items_failed > 0 as a stage error, and three
-- of those auto-pause the domain. While it is paused no venue reaches the
-- domain worker: 260 qmeet.nl places staged on 2026-12-20 have waited since.
--
-- Same fault and same fix as 20261218132012_event_commit_deterministic_rejections
-- for events. Retrying cannot change the outcome: the content already exists,
-- and the row is already rejected with that reason. Every other commit error
-- still fails the stage.
--
-- The body is patched with one exact replacement on the live definition, not
-- restated, so later edits to the function survive. The queue is re-enabled
-- here because its only failures were this class; if a different error
-- appears it auto-pauses again on its own.
set local lock_timeout = '5s';

do $patch$
declare
  v_old constant text := $old$VALUES (r.id, 'commit', 'rejected', 'batch', jsonb_build_object('error', SQLERRM));$old$;
  v_new constant text := $new$VALUES (r.id, 'commit', 'rejected', 'batch', jsonb_build_object('error', SQLERRM,
        'expected_rejection', SQLSTATE = '23505' AND SQLERRM LIKE 'Matching content already exists%'));$new$;
  v_def text;
  v_code text;
begin
  -- v_def is what gets rewritten; v_code (comments stripped) is what gets
  -- searched, so prose in the function cannot satisfy or break a check.
  v_def := pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
  if position(v_new in v_code) > 0 then
    return; -- already applied
  end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_venue_staging_batch: expected exactly one commit ingestion_event insert';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

update public.admin_automations
set enabled = true,
    consecutive_failures = 0
where slug = 'venue_ingestion_queue'
  and enabled = false
  and last_run_status = 'auto_paused';

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
  v_guard text;
begin
  if position($t$'expected_rejection', SQLSTATE = '23505' AND SQLERRM LIKE 'Matching content already exists%'$t$ in v_code) = 0 then
    raise exception 'commit_venue_staging_batch: expected-rejection class missing after patch';
  end if;
  -- The guard being classified (api_private.guard_content_insert, from
  -- 20261211193750) must still raise unique_violation with this message, or
  -- the classification matches nothing.
  if to_regprocedure('api_private.guard_content_insert()') is null then
    raise exception 'api_private.guard_content_insert no longer exists';
  end if;
  v_guard := regexp_replace(pg_get_functiondef('api_private.guard_content_insert()'::regprocedure), '--[^\n]*', '', 'g');
  if position($t$raise unique_violation using message='Matching content already exists'$t$ in v_guard) = 0 then
    raise exception 'api_private.guard_content_insert no longer raises the Matching content already exists unique_violation';
  end if;
end $verify$;
