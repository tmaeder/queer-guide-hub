-- Event staging: close re-fetches of festival-programme occurrences that are
-- already published, and link each to its event.
--
-- What was stuck (measured 2026-12-18): 57 event staging rows at
-- dedup_status 'duplicate', review_status 'pending_review', disposition
-- 'pending', all from festival-programme. Each matched a live event by title,
-- city and time. The existing closer for this case,
-- api_private.reconcile_festival_occurrence_duplicates, matched 0 of them: it
-- also requires the programme page's host to equal the event's official-source
-- host (11 of 52 do; festival programmes are often published on another
-- domain), the venue string to be identical, and an exact parent edition.
-- That closer is left as it is.
--
-- This file closes only a re-fetch that carries nothing the published event
-- does not already have. A row is closed when:
--   * no person has reviewed it, and no review_queue row for it was resolved
--     by a person;
--   * the matched event is live (not merged), public and approved;
--   * the despaced title is identical;
--   * the start instant is identical, and the end is absent or identical;
--   * the venue is blank on the re-fetch, identical, or one spelling contains
--     the other ("Hotel Delfin" / "Hotel Delfin Beach Resort", "Limelight" /
--     "Limelight, 355 S. Monarch St, Aspen ...");
--   * no ingestion worker holds a live lease on it.
-- Measured: 47 rows. Left in the inbox: 3 whose venue genuinely differs
-- ("Datacom stage, Odlins Plaza" vs "Odlins Plaza"; "FRIEDA 23 Seminarraum"
-- vs "li.wu. FRIEDA 23"), and the rows whose matched event is a different
-- occurrence or a different day (the dedup matched a daily item to the wrong
-- day; those are not duplicates and need a person).
--
-- Each closed row: disposition 'skipped', target_record_id = the event,
-- an error_message saying why, its open review_queue rows resolved, any
-- single-member inbox case for it deactivated once the inbox no longer lists
-- it, and an ingestion_events entry. The events themselves are not touched.

create temp table _event_refetch on commit drop as
select s.id, e.id as event_id, s.disposition as old_disposition, s.error_message as old_error
from public.ingestion_staging s
join public.events e on e.id = s.dedup_match_id
where s.target_table = 'events'
  and s.disposition = 'pending'
  and s.dedup_status = 'duplicate'
  and s.dedup_match_table = 'events'
  and s.reviewed_by is null
  and s.target_record_id is null
  and e.duplicate_of_id is null
  and e.is_public
  and e.review_status = 'approved'
  and public.dedup_despace(s.normalized_data->>'title') = public.dedup_despace(e.title)
  and pg_input_is_valid(s.normalized_data->>'start_date', 'timestamptz')
  and (s.normalized_data->>'start_date')::timestamptz = e.start_date
  and (nullif(s.normalized_data->>'end_date', '') is null
       or (pg_input_is_valid(s.normalized_data->>'end_date', 'timestamptz')
           and (s.normalized_data->>'end_date')::timestamptz is not distinct from e.end_date))
  and (
    btrim(coalesce(s.normalized_data->>'venue_name', '')) = ''
    or lower(btrim(s.normalized_data->>'venue_name')) = lower(btrim(coalesce(e.venue_name, '')))
    or (length(btrim(s.normalized_data->>'venue_name')) >= 4
        and length(btrim(coalesce(e.venue_name, ''))) >= 4
        and (strpos(public.dedup_despace(s.normalized_data->>'venue_name'), public.dedup_despace(e.venue_name)) > 0
             or strpos(public.dedup_despace(e.venue_name), public.dedup_despace(s.normalized_data->>'venue_name')) > 0))
  )
  and not exists (
    select 1 from public.review_queue q
    where q.entity_type = 'ingestion_staging' and q.entity_id = s.id and q.resolved_by is not null)
  and not exists (
    select 1 from api_private.ingestion_domain_queue q
    where q.staging_id = s.id and q.lease_expires_at > now());

select set_config('app.ingestion_defer_dispatch', 'on', true);

update public.ingestion_staging s
set disposition = 'skipped',
    target_record_id = r.event_id,
    processed_at = now(),
    error_message = 'event_exists: events ' || r.event_id
      || '; re-fetch matches the published occurrence (title, start, end, venue)'
from _event_refetch r
where s.id = r.id;

update public.review_queue q
set status = 'resolved', resolved_at = now()
from _event_refetch r
where q.entity_type = 'ingestion_staging'
  and q.entity_id = r.id
  and q.status = 'pending';

-- Two materialized steps: admin_review_item costs ~0.13s a call, so it must
-- run only for the cases of these rows, never as a filter over every case.
with mine as materialized (
  select c.id, r.id as staging_id
  from public.admin_review_cases c
  join _event_refetch r on c.item->>'id' = r.id::text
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
select r.id, 'stall_resolution', 'migration:event_staging_refetch_link_existing',
       r.old_disposition, 'skipped',
       jsonb_build_object(
         'policy', 'event_staging_refetch:v1:published_occurrence',
         'field', 'disposition',
         'event_id', r.event_id,
         'previous_error_message', r.old_error)
from _event_refetch r;

do $verify$
declare
  v_closed int;
  v_bad int;
begin
  select count(*) into v_closed from _event_refetch;
  if v_closed = 0 then
    raise notice 'event_staging_refetch_link_existing: nothing to close';
  end if;

  -- P1: every closed row is skipped and linked to its event.
  select count(*) into v_bad
  from _event_refetch r
  join public.ingestion_staging s on s.id = r.id
  where s.disposition <> 'skipped' or s.target_record_id is distinct from r.event_id;
  if v_bad <> 0 then
    raise exception 'P1 failed: % rows not skipped and linked', v_bad;
  end if;

  -- P2: no review_queue row for a closed row is still pending.
  select count(*) into v_bad
  from _event_refetch r
  join public.review_queue q on q.entity_type = 'ingestion_staging' and q.entity_id = r.id
  where q.status = 'pending';
  if v_bad <> 0 then
    raise exception 'P2 failed: % review_queue rows still pending', v_bad;
  end if;

  -- P3: the linked events are still live and public (this file never writes them).
  select count(*) into v_bad
  from _event_refetch r
  join public.events e on e.id = r.event_id
  where e.duplicate_of_id is not null or not e.is_public;
  if v_bad <> 0 then
    raise exception 'P3 failed: % linked events are not live and public', v_bad;
  end if;

  -- P4: one event per closed row.
  select count(*) into v_bad
  from _event_refetch r
  where not exists (
    select 1 from public.ingestion_events ie
    where ie.staging_id = r.id and ie.actor = 'migration:event_staging_refetch_link_existing');
  if v_bad <> 0 then
    raise exception 'P4 failed: % closed rows have no ingestion_events entry', v_bad;
  end if;
end
$verify$;
