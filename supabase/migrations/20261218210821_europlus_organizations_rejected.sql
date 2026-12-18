-- Europlus fetish calendar: reject the unverified organisations.
--
-- Owner decision 2026-12-18. The one-off Europlus spreadsheet import (16
-- December) left 51 organisation staging rows in Review, held with "Confirm
-- organization identity and current activity before publication". The review
-- automation already tried each one: every job is blocked
-- (insufficient_confidence or source_unavailable), none leased. 50 carry the
-- note "Organization identity or country unverified", 1 "Multiple directory
-- organizations share primary identity URL".
--
-- This file rejects the rows no person has reviewed (review_status and
-- disposition 'rejected', reviewed_at now, a review note giving the decision),
-- resolves any pending review_queue row, deactivates their single-row inbox
-- cases once the inbox no longer lists them, and writes an ingestion_events
-- entry per row. The 10 Europlus organisations a person already approved are
-- not touched; the organisation commit step handles them. No organisation is
-- written. There is no recurring Europlus importer, so nothing re-stages them.

create temp table _europlus_orgs on commit drop as
select s.id, s.disposition as old_disposition, s.review_status as old_review_status,
       s.review_notes as old_notes
from public.ingestion_staging s
where s.source_name = 'europlus-fetish-calendar'
  and s.target_table = 'organizations'
  and s.disposition = 'pending'
  and s.review_status = 'pending_review'
  and s.reviewed_by is null
  and not exists (
    select 1 from api_private.ingestion_domain_queue q
    where q.staging_id = s.id and q.lease_expires_at > now());

select set_config('app.ingestion_defer_dispatch', 'on', true);

update public.ingestion_staging s
set review_status = 'rejected',
    disposition = 'rejected',
    reviewed_at = now(),
    processed_at = now(),
    review_notes = coalesce(s.review_notes || E'\n', '')
      || 'Owner decision 2026-12-18: unverified Europlus organisation rejected; identity and current activity could not be confirmed'
from _europlus_orgs p
where s.id = p.id;

update public.review_queue q
set status = 'resolved', resolved_at = now()
from _europlus_orgs p
where q.entity_type = 'ingestion_staging'
  and q.entity_id = p.id
  and q.status = 'pending';

-- admin_review_item costs ~0.13s a call: run it only for these rows' cases.
with mine as materialized (
  select c.id, p.id as staging_id
  from public.admin_review_cases c
  join _europlus_orgs p on c.item->>'id' = p.id::text
  where c.active
    and c.family = 'record'
    and c.item->>'queue_type' = 'staging'
    and jsonb_typeof(c.members) = 'array'
    and jsonb_array_length(c.members) = 1
), gone as materialized (
  select m.id from mine m where public.admin_review_item('staging', m.staging_id) is null
)
update public.admin_review_cases c
set active = false, updated_at = now()
where c.id in (select g.id from gone g);

insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
select p.id, 'review', 'migration:europlus_organizations_rejected',
       p.old_review_status, 'rejected',
       jsonb_build_object(
         'policy', 'europlus_organization:v1:owner_decision_2026-12-18',
         'previous_disposition', p.old_disposition,
         'previous_review_notes', p.old_notes)
from _europlus_orgs p;

do $verify$
declare
  v_bad int;
begin
  -- P1: every selected row is rejected in both columns.
  select count(*) into v_bad
  from _europlus_orgs p join public.ingestion_staging s on s.id = p.id
  where s.disposition <> 'rejected' or s.review_status <> 'rejected';
  if v_bad <> 0 then
    raise exception 'P1 failed: % Europlus organisations not rejected', v_bad;
  end if;

  -- P2: no unreviewed Europlus organisation is left in Review.
  select count(*) into v_bad
  from public.ingestion_staging s
  where s.source_name = 'europlus-fetish-calendar'
    and s.target_table = 'organizations'
    and s.disposition = 'pending'
    and s.review_status = 'pending_review'
    and s.reviewed_by is null;
  if v_bad <> 0 then
    raise exception 'P2 failed: % unreviewed Europlus organisations still open', v_bad;
  end if;

  -- P3: no row a person reviewed was touched.
  select count(*) into v_bad
  from _europlus_orgs p join public.ingestion_staging s on s.id = p.id
  where s.reviewed_by is not null;
  if v_bad <> 0 then
    raise exception 'P3 failed: % human-reviewed rows were rejected', v_bad;
  end if;

  -- P4: one event per rejected row.
  select count(*) into v_bad
  from _europlus_orgs p
  where not exists (
    select 1 from public.ingestion_events ie
    where ie.staging_id = p.id and ie.actor = 'migration:europlus_organizations_rejected');
  if v_bad <> 0 then
    raise exception 'P4 failed: % rows have no ingestion_events entry', v_bad;
  end if;
end
$verify$;
