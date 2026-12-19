-- Flyer-scan organisations: send them to the review inbox.
--
-- Owner decision 2026-12-18. 9 organisation staging rows from community flyer
-- scans (source_type 'community-flyer', 12-16 December) stopped after the
-- normalise step: nothing validates organisations from flyer scans, so they
-- sat at review_status 'auto', ai_validation_status 'pending' and never
-- reached the inbox, which lists rows at review_status 'pending_review'.
--
-- This file moves them to Review (review_status 'pending_review',
-- ai_validation_status 'needs_review') with a note per row saying what to
-- check. Approving one in the inbox promotes its validation status
-- (trg_staging_human_approval_clears_validation), and the organisation commit
-- step (organization_staging_commit) then publishes it. That step needs a
-- country: a row approved without one comes back to Review with
-- "country could not be resolved". Only 3 of the 9 scans carry a country.
--
-- Nothing is published or rejected here, and no organisation is written.

create temp table _flyer_orgs on commit drop as
select s.id, s.review_status as old_review_status, s.ai_validation_status as old_validation,
  concat_ws('; ',
    'Flyer scan: check this is a queer organisation, then approve or reject',
    case when s.normalized_data->'tags' ? 'writer' or s.normalized_data->'tags' ? 'drag' or s.normalized_data->'tags' ? 'burlesque'
      then 'tagged as a performer or writer: probably a person, not an organisation' end,
    case when public.org_normalize_domain(coalesce(s.normalized_data#>>'{contacts,website}', s.normalized_data->>'website')) ~ '(^|\.)(youtube\.com|youtu\.be|facebook\.com|instagram\.com)$'
      then 'its only website is a social-media page' end,
    case when nullif(btrim(s.normalized_data#>>'{location,country}'), '') is null
      then 'no country in the scan: add one before approving, or the commit step sends it back' end
  ) as note
from public.ingestion_staging s
where s.target_table = 'organizations'
  and s.source_type = 'community-flyer'
  and s.disposition = 'pending'
  and s.review_status = 'auto'
  and s.ai_validation_status = 'pending'
  and s.reviewed_by is null;

update public.ingestion_staging s
set review_status = 'pending_review',
    ai_validation_status = 'needs_review',
    review_notes = coalesce(s.review_notes || E'\n', '') || f.note,
    updated_at = now()
from _flyer_orgs f
where s.id = f.id;

insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
select f.id, 'review', 'migration:flyer_scan_organizations_to_review', f.old_review_status, 'pending_review',
       jsonb_build_object('policy', 'flyer_scan_organization:v1:to_review',
                          'previous_ai_validation_status', f.old_validation, 'note', f.note)
from _flyer_orgs f;

do $verify$
declare
  v_bad int;
begin
  -- P1: every flyer-scan organisation row still open is in Review.
  select count(*) into v_bad
  from public.ingestion_staging s
  where s.target_table = 'organizations'
    and s.source_type = 'community-flyer'
    and s.disposition = 'pending'
    and s.review_status <> 'pending_review';
  if v_bad <> 0 then
    raise exception 'P1 failed: % flyer-scan organisation rows not in Review', v_bad;
  end if;

  -- P2: the inbox source lists them.
  select count(*) into v_bad
  from _flyer_orgs f
  where not exists (select 1 from public.triage_src_staging t where t.id = f.id);
  if v_bad <> 0 then
    raise exception 'P2 failed: % rows are not listed by triage_src_staging', v_bad;
  end if;

  -- P3: nothing was published or rejected.
  select count(*) into v_bad
  from _flyer_orgs f join public.ingestion_staging s on s.id = f.id
  where s.disposition <> 'pending';
  if v_bad <> 0 then
    raise exception 'P3 failed: % rows are no longer pending', v_bad;
  end if;
end
$verify$;
