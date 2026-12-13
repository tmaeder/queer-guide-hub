-- One code per event date defect.
--
-- Two validators flagged the same four date defects under different names:
--
--   defect                   event-source-contract   pipeline-validate (kept)
--   no start date            E_START_DATE_MISSING    E_MISSING_START_DATE
--   start date unreadable    E_START_DATE_INVALID    E_INVALID_START_DATE
--   end date unreadable      E_END_DATE_INVALID      E_INVALID_END_DATE
--   end before start         E_DATE_ORDER_INVALID    E_END_BEFORE_START
--
-- The contract writes its codes into
-- normalized_data.metadata.source_contract.errors at staging time, and
-- pipeline-validate copies those into its own list AND adds its own code for the
-- same defect. So such a row was rejected with two codes for one problem.
-- Measured on prod 2026-12-12: 1,146 rows carry E_START_DATE_MISSING and all
-- also carry E_MISSING_START_DATE; 21 rows carry E_DATE_ORDER_INVALID and all
-- also carry E_END_BEFORE_START; no row carries E_START_DATE_INVALID or
-- E_END_DATE_INVALID in its validation result. Summing the codes counted those
-- rows twice.
--
-- The contract now emits the pipeline-validate names (same commit), which
-- pipeline-validate's Set dedupe collapses to one entry. This file rewrites the
-- stored history so the old names disappear from the data too:
--   * ai_validation_result.errors: old names mapped to the kept ones, deduped,
--     first-occurrence order kept;
--   * normalized_data.metadata.source_contract.errors: same mapping, so a
--     re-validation reads the kept names;
--   * the explanation rows for the old names are deactivated, not deleted.
--
-- The pipeline-validate names are kept because they are the validator's own
-- codes, every row with an old name already carries them, and
-- E_MISSING_START_DATE has user-facing translations in src/i18n/locales
-- (profile.submissions.reasons).

begin;

set local statement_timeout = '10min';

create temporary table _date_code_map (old_code text primary key, new_code text not null) on commit drop;
insert into _date_code_map values
  ('E_START_DATE_MISSING', 'E_MISSING_START_DATE'),
  ('E_START_DATE_INVALID', 'E_INVALID_START_DATE'),
  ('E_END_DATE_INVALID',   'E_INVALID_END_DATE'),
  ('E_DATE_ORDER_INVALID', 'E_END_BEFORE_START');

-- Per kept code: rows whose validation result carries it under either name.
create temporary table _date_code_before on commit drop as
select m.new_code, count(s.id) as n_rows
from _date_code_map m
left join public.ingestion_staging s
  on s.ai_validation_result->'errors' ?| array[m.old_code, m.new_code]
group by m.new_code;

update public.ingestion_staging s
set ai_validation_result = case
      when s.ai_validation_result->'errors' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID'] then
        jsonb_set(s.ai_validation_result, '{errors}', (
          select coalesce(jsonb_agg(t.code order by t.first_ord), '[]'::jsonb)
          from (
            select coalesce(m.new_code, e.code) as code, min(e.ord) as first_ord
            from jsonb_array_elements_text(s.ai_validation_result->'errors') with ordinality as e(code, ord)
            left join _date_code_map m on m.old_code = e.code
            group by 1
          ) t))
      else s.ai_validation_result
    end,
    normalized_data = case
      when s.normalized_data #> '{metadata,source_contract,errors}' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID'] then
        jsonb_set(s.normalized_data, '{metadata,source_contract,errors}', (
          select coalesce(jsonb_agg(t.code order by t.first_ord), '[]'::jsonb)
          from (
            select coalesce(m.new_code, e.code) as code, min(e.ord) as first_ord
            from jsonb_array_elements_text(s.normalized_data #> '{metadata,source_contract,errors}') with ordinality as e(code, ord)
            left join _date_code_map m on m.old_code = e.code
            group by 1
          ) t))
      else s.normalized_data
    end
where s.ai_validation_result->'errors' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID']
   or s.normalized_data #> '{metadata,source_contract,errors}' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID'];

update public.pipeline_explanations
set active = false, updated_at = now()
where key in (
  'pipeline-validate:E_START_DATE_MISSING',
  'pipeline-validate:E_START_DATE_INVALID',
  'pipeline-validate:E_END_DATE_INVALID',
  'pipeline-validate:E_DATE_ORDER_INVALID'
);

do $verify$
declare
  v_bad bigint;
  r record;
begin
  -- P1: the old names are gone from validation results.
  select count(*) into v_bad from public.ingestion_staging
  where ai_validation_result->'errors' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID'];
  if v_bad <> 0 then
    raise exception 'P1 failed: % rows still carry an old date code in ai_validation_result', v_bad;
  end if;

  -- P2: and from the stored source contracts.
  select count(*) into v_bad from public.ingestion_staging
  where normalized_data #> '{metadata,source_contract,errors}' ?| array['E_START_DATE_MISSING','E_START_DATE_INVALID','E_END_DATE_INVALID','E_DATE_ORDER_INVALID'];
  if v_bad <> 0 then
    raise exception 'P2 failed: % rows still carry an old date code in source_contract', v_bad;
  end if;

  -- P3: the merge kept each defect on every row that had either name. A sweep
  -- that dropped a code instead of renaming it would pass P1 and P2.
  for r in
    select b.new_code, b.n_rows,
           (select count(*) from public.ingestion_staging s
             where s.ai_validation_result->'errors' ? b.new_code) as n_after
    from _date_code_before b
  loop
    if r.n_after < r.n_rows then
      raise exception 'P3 failed: % rows carried % under either name before, % carry it after',
        r.n_rows, r.new_code, r.n_after;
    end if;
  end loop;

  -- P4: no kept code's explanation was switched off, and no retired one is
  -- still active. Asserted on rows that exist rather than requiring them: the
  -- CI snapshot database has the schema but not the explanation seed rows, and
  -- on prod all eight rows exist (checked 2026-12-12).
  select count(*) into v_bad from _date_code_map m
  join public.pipeline_explanations p on p.key = 'pipeline-validate:' || m.new_code and not p.active;
  if v_bad <> 0 then
    raise exception 'P4 failed: % kept date codes have an inactive explanation', v_bad;
  end if;
  select count(*) into v_bad from _date_code_map m
  join public.pipeline_explanations p on p.key = 'pipeline-validate:' || m.old_code and p.active;
  if v_bad <> 0 then
    raise exception 'P4 failed: % retired date codes still have an active explanation', v_bad;
  end if;
end
$verify$;

commit;
