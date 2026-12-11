-- Tell a submitter why the pipeline rejected their submission.
--
-- community_submission_reconcile (99000101100000) copies the pipeline's verdict
-- back onto community_submissions.status, but not the reason. When a human
-- rejects, they write reviewer_notes and the profile shows it. When the
-- validator rejects, nobody writes anything, so the submitter sees "rejected"
-- and nothing else. Measured 2026-12-11: 96 rejected submissions, 68 with
-- reviewer_notes, 28 rejected by pipeline-validate with no note at all
-- (E_NO_LOCATION, E_TITLE_TOO_SHORT, E_MISSING_START_DATE,
-- E_ENTITY_TYPE_MISMATCH).
--
-- The reason lives on ingestion_staging, which is admin-only, so this is a
-- SECURITY DEFINER read scoped to auth.uid(). It returns only the validator's
-- blocking codes and their registry titles. It never returns staging
-- review_notes or error_message: those are written for operators and can carry
-- internal ids and SQL error text.
--
-- Read-only, so reviewer_notes stays a human field and nothing is backfilled.

create or replace function public.my_submission_rejection_reasons()
returns table (submission_id uuid, code text, title text)
language sql
stable
security definer
set search_path = public
as $fn$
  select c.id, e.code, p.title
  from public.community_submissions c
  cross join lateral (
    select s.ai_validation_result
    from public.ingestion_staging s
    where s.raw_data ? '_submission_id'
      and s.raw_data->>'_submission_id' = c.id::text
    order by s.updated_at desc
    limit 1
  ) s
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(s.ai_validation_result->'errors') = 'array'
         then s.ai_validation_result->'errors' else '[]'::jsonb end
  ) as e(code)
  left join public.pipeline_explanations p
    on p.key = 'pipeline-validate:' || e.code and p.active
  where auth.uid() is not null
    and c.submitted_by = auth.uid()
    and c.status = 'rejected'
    and c.promoted_to_id is null
    -- A human override outranks the validator, so its old errors are not the reason.
    and not (s.ai_validation_result ? 'human_override');
$fn$;

revoke all on function public.my_submission_rejection_reasons() from public, anon;
grant execute on function public.my_submission_rejection_reasons() to authenticated;

comment on function public.my_submission_rejection_reasons() is
  'Validator error codes (with registry titles) behind the caller''s own rejected community submissions. Scoped to auth.uid(); never returns staging notes.';

do $verify$
begin
  if has_function_privilege('anon', 'public.my_submission_rejection_reasons()', 'EXECUTE') then
    raise exception 'my_submission_rejection_reasons must not be executable by anon';
  end if;
  if not has_function_privilege('authenticated', 'public.my_submission_rejection_reasons()', 'EXECUTE') then
    raise exception 'my_submission_rejection_reasons must be executable by authenticated';
  end if;
end
$verify$;
