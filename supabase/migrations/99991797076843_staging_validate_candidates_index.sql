-- Index the work list pipeline-validate reads (1 of 3 staging drain indexes).
--
-- Seven hourly staging drains (mp_/vn_drain_validate, mp_/vn_drain_dedup,
-- mp_/vn_/city_drain_review) auto-paused between 2026-12-08 and 12-11 after
-- three HTTP 500s each; the nightly sync then unscheduled them, so those
-- pipeline stages have been stopped for days. The function log names the
-- cause: "jsonResponse 500: load: canceling statement due to statement
-- timeout", i.e. the stage's own work-list SELECT hit PostgREST's 8 s ceiling.
--
-- pipeline-validate loads
--   ai_validation_status = 'pending' AND disposition = 'pending'
--   AND normalized_data IS NOT NULL [AND entity_type = $1]
--   ORDER BY created_at LIMIT n
-- and the only usable index was idx_ingestion_staging_disposition, so every
-- call heap-scans all ~41k pending-disposition rows (25,930 blocks) to find a
-- few hundred. Measured on prod 2026-12-12 for entity_type='venue': 23,683 ms,
-- 3 rows returned. With this index (650 rows match the predicate): 118 ms.
--
-- The predicate must stay in step with the .eq/.not chain in
-- pipeline-validate/index.ts; guarded by
-- src/lib/__tests__/stagingDrainCandidateIndexes.test.ts.

-- Built under a 2 s lock_timeout with retries. The SHARE lock blocks staging
-- writes for the build (measured 7-8 s on prod, 287k rows / 510 MB heap), so
-- each of the three indexes is its own migration and its own transaction: no
-- writer waits longer than one build. Applied in one file, the three builds
-- would hold the lock for about 23 s.

do $mig$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists ingestion_staging_validate_candidates_idx
        on public.ingestion_staging (entity_type, created_at)
        where ai_validation_status = 'pending'
          and disposition = 'pending'
          and normalized_data is not null;
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$mig$;

do $verify$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'ingestion_staging'
      and indexname = 'ingestion_staging_validate_candidates_idx'
  ) then
    raise exception 'ingestion_staging_validate_candidates_idx was not created';
  end if;
end
$verify$;
