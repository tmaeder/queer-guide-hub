-- Index the work list pipeline-review-gate reads (3 of 3 staging drain indexes).
--
-- See 99991797067435 for the incident: seven staging drains auto-paused on
-- "load: canceling statement due to statement timeout".
--
-- pipeline-review-gate reads pipeline_review_gate_candidates(), whose base
-- predicate is
--   ai_validation_status = 'approved' AND disposition = 'pending'
--   AND (review_status = 'pending_review' OR (NOT p_sweep AND review_status = 'auto'))
--   [AND entity_type = $1]
-- The existing partial indexes cover pending_review only, so the 'auto' arm
-- fell back to scanning every pending-disposition row. Measured on prod
-- 2026-12-12, pipeline_review_gate_candidates(100,'venue'), warm cache:
-- 1,558 ms without this index, 471 ms with it. 1,035 rows match.
--
-- review_status IN ('pending_review','auto') is the union of both arms, so
-- the planner can use this index for either value of p_sweep. Guarded by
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
      create index if not exists ingestion_staging_review_candidates_idx
        on public.ingestion_staging (entity_type, created_at)
        where ai_validation_status = 'approved'
          and disposition = 'pending'
          and review_status in ('pending_review', 'auto');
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
      and indexname = 'ingestion_staging_review_candidates_idx'
  ) then
    raise exception 'ingestion_staging_review_candidates_idx was not created';
  end if;
end
$verify$;
