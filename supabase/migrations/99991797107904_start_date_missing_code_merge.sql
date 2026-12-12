-- One code for "event has no start date".
--
-- Two validators flagged the same defect under two names:
--   * _shared/event-source-contract.ts wrote E_START_DATE_MISSING into
--     normalized_data.metadata.source_contract.errors at staging time;
--   * pipeline-validate copies those contract errors into its own list AND
--     adds E_MISSING_START_DATE for the same missing start.
-- So every source-adapter event without a start date was rejected with both
-- codes. Measured on prod 2026-12-12: 1,146 rows carry E_START_DATE_MISSING,
-- and all 1,146 also carry E_MISSING_START_DATE. Summing the two codes
-- counted those rows twice.
--
-- The contract now emits E_MISSING_START_DATE (same commit), which
-- pipeline-validate's Set dedupe collapses to one entry. This file rewrites the
-- stored history so the old name disappears from the data too:
--   * ai_validation_result.errors: old name mapped to the new one, deduped,
--     first-occurrence order kept;
--   * normalized_data.metadata.source_contract.errors: same mapping, so a
--     re-validation reads the new name;
--   * the explanation row for the old name is deactivated, not deleted.
--
-- All 1,146 rows are disposition 'rejected' Ticketmaster events, so the
-- ingestion_domain_queue_update trigger returns early for them (it only
-- enqueues 'pending'/'approved') and nothing is re-processed.
--
-- E_MISSING_START_DATE is kept rather than the other name because it is the
-- validator's own code, the more common one (1,500 rows), and the one with
-- user-facing translations in src/i18n/locales (profile.submissions.reasons).

set local statement_timeout = '10min';

create temporary table _start_code_before on commit drop as
select count(*) as n_missing
from public.ingestion_staging
where ai_validation_result->'errors' ?| array['E_MISSING_START_DATE', 'E_START_DATE_MISSING'];

update public.ingestion_staging s
set ai_validation_result = case
      when s.ai_validation_result->'errors' ? 'E_START_DATE_MISSING' then
        jsonb_set(s.ai_validation_result, '{errors}', (
          select coalesce(jsonb_agg(t.code order by t.first_ord), '[]'::jsonb)
          from (
            select case when e.code = 'E_START_DATE_MISSING' then 'E_MISSING_START_DATE' else e.code end as code,
                   min(e.ord) as first_ord
            from jsonb_array_elements_text(s.ai_validation_result->'errors') with ordinality as e(code, ord)
            group by 1
          ) t))
      else s.ai_validation_result
    end,
    normalized_data = case
      when s.normalized_data #> '{metadata,source_contract,errors}' ? 'E_START_DATE_MISSING' then
        jsonb_set(s.normalized_data, '{metadata,source_contract,errors}', (
          select coalesce(jsonb_agg(t.code order by t.first_ord), '[]'::jsonb)
          from (
            select case when e.code = 'E_START_DATE_MISSING' then 'E_MISSING_START_DATE' else e.code end as code,
                   min(e.ord) as first_ord
            from jsonb_array_elements_text(s.normalized_data #> '{metadata,source_contract,errors}') with ordinality as e(code, ord)
            group by 1
          ) t))
      else s.normalized_data
    end
where s.ai_validation_result->'errors' ? 'E_START_DATE_MISSING'
   or s.normalized_data #> '{metadata,source_contract,errors}' ? 'E_START_DATE_MISSING';

update public.pipeline_explanations
set active = false, updated_at = now()
where key = 'pipeline-validate:E_START_DATE_MISSING';

do $verify$
declare
  v_bad bigint;
  v_before bigint;
  v_after bigint;
begin
  -- P1: the old name is gone from validation results.
  select count(*) into v_bad from public.ingestion_staging
  where ai_validation_result->'errors' ? 'E_START_DATE_MISSING';
  if v_bad <> 0 then
    raise exception 'P1 failed: % rows still carry E_START_DATE_MISSING in ai_validation_result', v_bad;
  end if;

  -- P2: and from the stored source contracts.
  select count(*) into v_bad from public.ingestion_staging
  where normalized_data #> '{metadata,source_contract,errors}' ? 'E_START_DATE_MISSING';
  if v_bad <> 0 then
    raise exception 'P2 failed: % rows still carry E_START_DATE_MISSING in source_contract', v_bad;
  end if;

  -- P3: the merge kept the defect on every row that had either name. A sweep
  -- that dropped the code instead of renaming it would pass P1 and P2.
  select n_missing into v_before from _start_code_before;
  select count(*) into v_after from public.ingestion_staging
  where ai_validation_result->'errors' ? 'E_MISSING_START_DATE';
  if v_after < v_before then
    raise exception 'P3 failed: % rows carried a start-date code before, % carry E_MISSING_START_DATE after', v_before, v_after;
  end if;

  -- P4: the surviving code still has an active explanation.
  if not exists (select 1 from public.pipeline_explanations
                 where key = 'pipeline-validate:E_MISSING_START_DATE' and active) then
    raise exception 'P4 failed: pipeline-validate:E_MISSING_START_DATE has no active explanation';
  end if;
end
$verify$;
