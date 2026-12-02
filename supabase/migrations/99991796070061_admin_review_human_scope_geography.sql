-- Admin review 'human' scope: geography cases reach a person only when the safety-relevant part failed.
--
-- 99991796066282 counted every case with read_risk = 'safety' as human. For geography that label is
-- SOURCE-WIDE (admin_review_sources.risk = 'safety' for the whole 'geography' queue), not a property
-- of the row. Measured 2026-11-30: of 1,373 human-visible cases, ~1,155 were geography, and almost
-- all of them had already passed the part that matters for safety:
--
--   * country_match = true -- the assigned country agrees with the coordinate polygon. Country is
--     what safety gating (location_is_high_risk) reads, so a wrong country is an outing risk; a
--     right country with an unresolved "city or subdivision?" question is not.
--   * 597 city_identity + ~190 record rows: "No corroborated settlement classification", "GeoNames
--     section of populated place", "Administrative area ..." -- research exhausted (7-8 attempts,
--     mostly missing_source). The safe status quo is "keep the record as is"; a person adds nothing
--     a source did not.
--   * 185 CITY_LIFECYCLE_UNRESOLVED -- unpublished tmp- placeholder shells (publication_ready false,
--     hard_blocker false). Publish-or-archive housekeeping, not outing/safety.
--
-- What stays human for geography:
--   * country check failed: country_match is not true (false, or no polygon match) or the place is
--     more than 50 km from its linked city;
--   * the sources contradict each other: settlement vs subdivision conflict, identifier describes a
--     non-settlement, archived city reactivated with linked records.
--
-- Result in a rolled-back dry run: human-visible 1,373 -> 301, with ~14 event-quality cases in the
-- queue that #6037's arms are draining. The hidden geography cases stay visible as blocked research
-- on the Automation tab; nothing is closed or rewritten here.
--
-- Only admin_review_human_reason is replaced; admin_review_needs_human wraps it, so the list and
-- the header count cannot disagree. Still no SET clause (inlining; see 99991796066282).

create or replace function api_private.admin_review_human_reason(
 p_source_keys text[], p_item jsonb, p_read_risk text, p_work_stage text, p_escalated boolean
) returns text
language sql
immutable
as $fn$
 select case
  when coalesce(p_work_stage, '') = 'research' then null
  when 'dedup-review' = any(coalesce(p_source_keys, '{}'))
   and coalesce(p_item->>'content_type', '') in ('personality', 'personalities') then 'personality_duplicate'
  when coalesce(p_item->'risk_flags' ? 'namesake', false) then 'namesake'
  when coalesce(p_item->'meta'->>'field', '') = 'safety_notes' then 'safety_notes'
  when coalesce(p_item->'meta'->>'field', '') like 'accessibility%'
   or coalesce(p_item->'risk_flags' ? 'accessibility', false) then 'accessibility'
  when coalesce(p_source_keys && array['moderation','submissions'], false) then 'moderation'
  when 'brand-ownership' = any(coalesce(p_source_keys, '{}')) then 'brand_ownership'
  when 'personality-publication' = any(coalesce(p_source_keys, '{}')) then 'personality_publication'
  when coalesce(p_item->'meta'->>'review_conflict', '') = 'true'
   or coalesce(p_item->'risk_flags'->>'conflict', '') = 'true' then 'conflict'
  when coalesce(p_escalated, false) then 'machine_failed'
  -- Geography's 'safety' is source-wide: decide per row.
  when 'geography' = any(coalesce(p_source_keys, '{}')) and coalesce(p_read_risk, '') = 'safety' then
   case
    when coalesce(p_item->'meta'->>'review_type', '') = 'CITY_LIFECYCLE_UNRESOLVED' then null
    when coalesce(p_item->'meta'->'checks'->>'country_match', '') <> 'true' then 'geography_country'
    when jsonb_typeof(p_item->'meta'->'checks'->'distance_to_city_m') = 'number'
     and (p_item->'meta'->'checks'->>'distance_to_city_m')::numeric > 50000 then 'geography_country'
    when coalesce(p_item->'meta'->'checks'->>'reason', '') in (
      'Settlement and subdivision classifications conflict',
      'Identifier describes a non-settlement; verify the record identity',
      'Archived city was reactivated or acquired a linked record; inspect identity and geography.'
     ) then 'conflict'
   end
  when coalesce(p_read_risk, '') = 'safety' then 'safety'
 end
$fn$;

revoke all on function api_private.admin_review_human_reason(text[], jsonb, text, text, boolean)
 from public, anon, authenticated;

do $verify$
begin
 -- A wrong country is an outing risk: it must stay human.
 if api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"country_match":false,"reason":"x"}}}', 'safety', 'blocked', false)
   is distinct from 'geography_country'
  or api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"reason":"No country polygon match; inspect coastal and territory evidence"}}}', 'safety', 'blocked', false)
   is distinct from 'geography_country'
  or api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"country_match":true,"distance_to_city_m":80000}}}', 'safety', 'blocked', false)
   is distinct from 'geography_country'
  or api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"country_match":true,"reason":"Settlement and subdivision classifications conflict"}}}', 'safety', 'blocked', false)
   is distinct from 'conflict'
 then
  raise exception 'P1 failed: a geography case with a country or identity conflict is not human';
 end if;
 -- Right country, unresolved classification: the machine's.
 if api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"country_match":true,"reason":"No corroborated settlement classification"}}}', 'safety', 'blocked', false)
   is not null
  or api_private.admin_review_human_reason(array['general-review','geography'],
   '{"meta":{"review_type":"CITY_LIFECYCLE_UNRESOLVED"}}', 'safety', 'blocked', false)
   is not null
 then
  raise exception 'P2 failed: a resolved-country geography case is still human';
 end if;
 -- Nothing else moved: non-geography safety, kept classes and escalation are unchanged.
 if api_private.admin_review_human_reason(array['quality-venue'], '{"meta":{"field":"cover_photo"}}', 'safety', 'blocked', false)
   is distinct from 'safety'
  or api_private.admin_review_human_reason(array['brand-ownership'], '{}', 'safety', 'ready', false)
   is distinct from 'brand_ownership'
  or api_private.admin_review_human_reason(array['geography'],
   '{"meta":{"checks":{"country_match":true}}}', 'safety', 'blocked', true)
   is distinct from 'machine_failed'
 then
  raise exception 'P3 failed: the change reached a class it should not touch';
 end if;
end $verify$;
