-- Rejected community submissions showed their submitter internal pipeline
-- text instead of a reason.
--
-- The profile Submissions list shows `community_submissions.reviewer_notes`
-- when it is set, else the failed validator checks, else nothing. Measured
-- 2026-12-13, 60 of the 65 rejected, unpublished submissions carried a note
-- no person wrote:
--   41  'reconcile: pipeline already dispositioned (rejected)'
--   19  'auto-unreconcilable: staged before the status reconciler existed; ...
--        pruned by the 90-day retention job ...'
--
-- The 41 come from run_community_submission_reconcile() (cron
-- community_submission_reconcile, hourly). When it closes a submission whose
-- pipeline row was rejected, it copies that row's review_notes or
-- error_message into reviewer_notes. Those are pipeline bookkeeping, not a
-- message to the submitter. The 19 were written once by 99980101100000 and
-- nothing writes that text any more.
--
-- This migration:
--   1. Stops the sync copying pipeline notes. reviewer_notes now only keeps
--      what is already there, so it holds only what a person writes. The
--      submitter still sees why a check failed: the profile reads the
--      validator codes through my_submission_rejection_reasons().
--   2. Clears the two machine-written notes from rejected, unpublished
--      submissions. The old text stays readable to admins in
--      content_revisions (community_submissions is versioned; the writes are
--      attributed to this migration, so the revisions are 'declared' and are
--      never pruned), and content_revision_revert_fields() can put it back.
--
-- The function is patched from its live definition rather than restated, so
-- nothing else in it can drift.

do $patch$
declare
  v_def   text := pg_get_functiondef('public.run_community_submission_reconcile(integer)'::regprocedure);
  v_re    text := $re$reviewer_notes\s*=\s*COALESCE\(\s*cs\.reviewer_notes,\s*CASE WHEN c\.disposition = 'rejected'\s*THEN NULLIF\(COALESCE\(c\.review_notes, c\.error_message\), ''\)\s*END\),$re$;
  v_hits  int;
begin
  select count(*) into v_hits from regexp_matches(v_def, v_re, 'g');
  if v_hits = 0 then
    if position('c.review_notes' in v_def) > 0 or position('c.error_message' in v_def) > 0 then
      raise exception 'run_community_submission_reconcile still reads pipeline notes but the expected assignment was not found; patch it by hand';
    end if;
    raise notice 'run_community_submission_reconcile already leaves reviewer_notes alone';
    return;
  end if;
  if v_hits > 1 then
    raise exception 'expected one reviewer_notes assignment in run_community_submission_reconcile, found %', v_hits;
  end if;
  execute regexp_replace(v_def, v_re, 'reviewer_notes    = cs.reviewer_notes,');
end
$patch$;

select set_config('app.actor', 'migration:99991797151443_submission_notes_hide_pipeline_text', true);

update public.community_submissions
   set reviewer_notes = null
 where status = 'rejected'
   and promoted_to_id is null
   and (reviewer_notes like 'reconcile: pipeline already dispositioned%'
        or reviewer_notes like 'auto-unreconcilable: %');

do $verify$
declare
  v_def  text := pg_get_functiondef('public.run_community_submission_reconcile(integer)'::regprocedure);
  v_left int;
begin
  -- P1: the sync no longer reads pipeline notes or error messages.
  if position('c.review_notes' in v_def) > 0 or position('c.error_message' in v_def) > 0 then
    raise exception 'P1 failed: run_community_submission_reconcile still copies pipeline notes';
  end if;

  -- P2: it still keeps a note a person already wrote.
  if position('reviewer_notes    = cs.reviewer_notes,' in v_def) = 0 then
    raise exception 'P2 failed: run_community_submission_reconcile no longer preserves reviewer_notes';
  end if;

  -- P3: no rejected, unpublished submission still shows either machine note.
  select count(*) into v_left
    from public.community_submissions
   where status = 'rejected'
     and promoted_to_id is null
     and (reviewer_notes like 'reconcile: pipeline already dispositioned%'
          or reviewer_notes like 'auto-unreconcilable: %');
  if v_left <> 0 then
    raise exception 'P3 failed: % rejected submissions still show pipeline text', v_left;
  end if;
end
$verify$;
