-- Europlus fetish calendar: reject the past nights, keep the 2027 ones.
--
-- Owner decision 2026-12-18. The Europlus spreadsheet import (one-off, 16
-- December, no recurring importer) left 653 event staging rows in Review, all
-- Lab.oratory nights in Berlin, each held with "Secondary calendar; confirm
-- date and opening hours with venue". 646 are dated before today (2022-03-03
-- to 2026-11-08, including 2 rows whose cell held only a city), 7 are in 2027.
-- Only 11 of the 653 dates have any Lab.oratory event in the corpus.
--
-- A past night can no longer be confirmed with the venue, which is the
-- condition the import set. The review automation already tried: every one of
-- these rows has a blocked job (insufficient_confidence, or
-- source_not_authorized for the 2 untitled rows), none leased. Those jobs are
-- left as the record of that attempt.
--
-- This file rejects the past rows (review_status and disposition 'rejected',
-- reviewed_at now, a review note giving the decision), resolves any pending
-- review_queue row, deactivates their single-row inbox cases once the inbox no
-- longer lists them, and writes an ingestion_events entry per row. The 7 rows
-- dated 2027 are not touched and stay in Review. No event is written.
--
-- The rows cannot come back: there is no recurring Europlus importer, and
-- reopen_named_europlus_event only fires for rows carrying its own
-- city-placeholder retirement note.

create temp table _europlus_past on commit drop as
select s.id, s.disposition as old_disposition, s.review_status as old_review_status,
       s.review_notes as old_notes
from public.ingestion_staging s
where s.source_name = 'europlus-fetish-calendar'
  and s.target_table = 'events'
  and s.disposition = 'pending'
  and s.reviewed_by is null
  and pg_input_is_valid(s.normalized_data#>>'{dates,start}', 'date')
  and (s.normalized_data#>>'{dates,start}')::date < date '2026-12-18'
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
      || 'Owner decision 2026-12-18: past Europlus night rejected; a secondary-calendar date that can no longer be confirmed with the venue'
from _europlus_past p
where s.id = p.id;

update public.review_queue q
set status = 'resolved', resolved_at = now()
from _europlus_past p
where q.entity_type = 'ingestion_staging'
  and q.entity_id = p.id
  and q.status = 'pending';

-- admin_review_item costs ~0.13s a call: run it only for these rows' cases.
with mine as materialized (
  select c.id, p.id as staging_id
  from public.admin_review_cases c
  join _europlus_past p on c.item->>'id' = p.id::text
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
select p.id, 'review', 'migration:europlus_past_nights_rejected',
       p.old_review_status, 'rejected',
       jsonb_build_object(
         'policy', 'europlus_past_night:v1:owner_decision_2026-12-18',
         'previous_disposition', p.old_disposition,
         'previous_review_notes', p.old_notes)
from _europlus_past p;

do $verify$
declare
  v_bad int;
begin
  -- P1: every selected row is rejected in both columns.
  select count(*) into v_bad
  from _europlus_past p join public.ingestion_staging s on s.id = p.id
  where s.disposition <> 'rejected' or s.review_status <> 'rejected';
  if v_bad <> 0 then
    raise exception 'P1 failed: % past Europlus rows not rejected', v_bad;
  end if;

  -- P2: no past Europlus event row is left open.
  select count(*) into v_bad
  from public.ingestion_staging s
  where s.source_name = 'europlus-fetish-calendar'
    and s.target_table = 'events'
    and s.disposition = 'pending'
    and s.reviewed_by is null
    and pg_input_is_valid(s.normalized_data#>>'{dates,start}', 'date')
    and (s.normalized_data#>>'{dates,start}')::date < date '2026-12-18';
  if v_bad <> 0 then
    raise exception 'P2 failed: % past Europlus event rows still open', v_bad;
  end if;

  -- P3: no row dated on or after 2026-12-18 was touched.
  select count(*) into v_bad
  from _europlus_past p join public.ingestion_staging s on s.id = p.id
  where (s.normalized_data#>>'{dates,start}')::date >= date '2026-12-18';
  if v_bad <> 0 then
    raise exception 'P3 failed: % future rows were rejected', v_bad;
  end if;

  -- P4: one event per rejected row.
  select count(*) into v_bad
  from _europlus_past p
  where not exists (
    select 1 from public.ingestion_events ie
    where ie.staging_id = p.id and ie.actor = 'migration:europlus_past_nights_rejected');
  if v_bad <> 0 then
    raise exception 'P4 failed: % rows have no ingestion_events entry', v_bad;
  end if;
end
$verify$;
