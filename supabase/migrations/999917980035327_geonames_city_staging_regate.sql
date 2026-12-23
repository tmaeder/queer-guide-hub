-- Re-gate GeoNames city staging rows that the generic quality rubric parked
-- for a person. pipeline-quality-score now scores cities and countries with
-- the 'place' rubric (_shared/place-quality.ts): name 30, coordinates 30,
-- country 30, timezone or population 10. Under the generic rubric every
-- GeoNames city scored 20-30 against a minimum of 40, and pipeline-review-gate
-- folds that score into its confidence, so 200 more were sent to review as
-- low_confidence at an ai_confidence of 1.0. On 2026-12-23 this was 1,217
-- open review cases with no decision a person could add.
--
-- Scope: GeoNames city rows still waiting (pending_review, disposition pending,
-- no human decision) that the validator approved, whose only review reason is
-- the score (no reason, or low_confidence). Each row gets the place score and
-- goes back to review_status 'auto', so the city pipeline (dedup, review gate,
-- commit) handles it like any other row. Dedup still runs before commit.
-- A row still under the 40 minimum is left where it is.
with scored as (
  select s.id,
    (case when btrim(coalesce(s.normalized_data->>'name','')) <> '' then 30 else 0 end
     + case when s.normalized_data#>>'{location,lat}' is not null
             and s.normalized_data#>>'{location,lng}' is not null then 30 else 0 end
     + case when coalesce(s.normalized_data#>>'{location,country_code}',
                          s.normalized_data#>>'{location,country}',
                          s.normalized_data->>'country_id', '') <> '' then 30 else 0 end
     + case when coalesce(s.normalized_data#>>'{metadata,timezone}',
                          s.normalized_data#>>'{metadata,population}', '') <> '' then 10 else 0 end
    ) as place_score
  from public.ingestion_staging s
  where s.source_type = 'geonames'
    and s.target_table = 'cities'
    and s.review_status = 'pending_review'
    and s.disposition = 'pending'
    and s.ai_validation_status = 'approved'
    and s.reviewed_by is null and s.reviewed_at is null
    and coalesce(s.enriched_data->>'review_reason', 'low_confidence') = 'low_confidence'
)
update public.ingestion_staging s
   set review_status = 'auto',
       enriched_data = (coalesce(s.enriched_data, '{}'::jsonb) - 'review_reason')
                       || jsonb_build_object('quality_score', sc.place_score,
                                             'quality_rubric', 'place',
                                             'regated_by', 'migration:999917980035327'),
       updated_at = now()
  from scored sc
 where sc.id = s.id and sc.place_score >= 40;

do $verify$
declare v_left integer;
begin
  -- Postcondition: no validator-approved GeoNames city that the place rubric
  -- passes is still waiting for a person on its score alone.
  select count(*) into v_left
    from public.ingestion_staging s
   where s.source_type = 'geonames' and s.target_table = 'cities'
     and s.review_status = 'pending_review' and s.disposition = 'pending'
     and s.ai_validation_status = 'approved' and s.reviewed_by is null
     and coalesce(s.enriched_data->>'review_reason', 'low_confidence') = 'low_confidence'
     and btrim(coalesce(s.normalized_data->>'name','')) <> ''
     and s.normalized_data#>>'{location,lat}' is not null
     and s.normalized_data#>>'{location,lng}' is not null
     and coalesce(s.normalized_data#>>'{location,country_code}',
                  s.normalized_data#>>'{location,country}',
                  s.normalized_data->>'country_id', '') <> '';
  if v_left <> 0 then
    raise exception 'geonames re-gate: % rows still parked on score alone', v_left;
  end if;
end $verify$;
