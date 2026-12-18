-- Foursquare venue staging: a source refresh no longer reopens a rejected row.
--
-- What was stuck (measured 2026-12-18): 56 Foursquare venue staging rows with
-- disposition 'pending' that nothing would ever process.
--
--   A. 45 rows: review_status 'rejected', disposition 'pending'. 13 were
--      rejected by a person; the rest by the Foursquare autonomy pass ("no
--      queer-scene source tag") or by the 30-day stale rule.
--   B. 3 rows: review_status 'auto', ai_validation_status 'rejected' (the
--      validator rejected them: Gay Massages London, Gay And Lesbian Help
--      Centre, Gay Star News).
--   C. 5 rows: review_status 'auto', ai_validation_status 'needs_review', and a
--      target_record_id pointing at a venue that already exists (Scarlet Bar,
--      Jackhammer, Brown Manor, Sameplace, Gay's the Word).
--
-- Why. source-foursquare writes staging in refresh mode with
-- refreshTerminalDispositions ['committed','inserted','updated','rejected'].
-- The refresh compares normalized_data, and Foursquare's normalized payload
-- carries the SEARCH that found the place (metadata.search_term,
-- discovery_evidence), so the same place returned by "gay bar" one hour and
-- "gay guesthouse" the next counts as changed. Every hourly fetch therefore:
--   1. sets disposition back to 'pending' (error_message, processed_at cleared)
--      while leaving review_status and ai_validation_status as they were;
--   2. the editorial gate then sets review_status 'pending_review' on rows in
--      its review list;
--   3. at 03:45 run_staging_auto_reject_stale rejects them again.
-- ingestion_events shows the loop: one row was "rejected" on 11-30 and then on
-- 12-02, 12-03, 12-04, 12-05, 12-06, 12-12, 12-13, 12-15, 12-16 and 12-18. A
-- person's rejection was being re-asked every day, and rows not in that hour's
-- review list sat as 'pending' with a 'rejected' verdict.
--
-- Group C is the committed-row version: the refresh reopens an inserted row so
-- the commit can re-run, the editorial gate then holds it at needs_review, and
-- commit never runs. The venue exists, so these close as 'skipped'.
--
-- The guard. A row whose review verdict is 'rejected', or whose validator
-- verdict is 'rejected' with no human approval, cannot be completed by any
-- stage: commit requires ai_validation_status 'approved' and review_status
-- auto/approved. Reopening it only produces a row nothing will process. So a
-- BEFORE UPDATE OF disposition trigger keeps such a row at 'rejected' (and
-- keeps its error_message and processed_at) when a writer moves it to
-- 'pending' without changing the verdict. A reopen that also changes the
-- verdict is untouched: the inbox's undo and reopen_named_europlus_event both
-- set review_status 'pending_review', and a human approval sets 'approved'.
-- Measured before writing: the only rows in the whole table in the state this
-- trigger refuses are the 48 Foursquare rows of groups A and B.
--
-- Nothing here changes a review verdict. Rows that were rejected stay
-- rejected; the repair only restores the disposition that went with the
-- verdict. Each changed row gets an ingestion_events entry with its prior
-- disposition and error_message.

create or replace function api_private.keep_staging_verdict_on_reopen()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.review_status = 'rejected'
     or (new.ai_validation_status = 'rejected'
         and new.review_status is distinct from 'approved') then
    new.disposition := old.disposition;
    new.error_message := old.error_message;
    new.processed_at := old.processed_at;
  end if;
  return new;
end
$fn$;

revoke all on function api_private.keep_staging_verdict_on_reopen() from public, anon, authenticated;

drop trigger if exists keep_staging_verdict_on_reopen on public.ingestion_staging;
create trigger keep_staging_verdict_on_reopen
  before update of disposition on public.ingestion_staging
  for each row
  when (old.disposition = 'rejected' and new.disposition = 'pending')
  execute function api_private.keep_staging_verdict_on_reopen();

-- The repair writes ~53 rows; each fires enqueue_ingestion_domain, whose
-- per-row dispatch call is slow. Closed rows need no processing, so defer it.
select set_config('app.ingestion_defer_dispatch', 'on', true);

-- Groups A and B: restore the disposition that goes with the verdict.
with picked as (
  select s.id, s.disposition, s.error_message, s.review_status, s.ai_validation_status,
         s.reviewed_by is not null as human
  from public.ingestion_staging s
  where s.target_table = 'venues'
    and s.source_name in ('foursquare', 'foursquare_os')
    and s.disposition = 'pending'
    and (s.review_status = 'rejected'
         or (s.ai_validation_status = 'rejected' and s.review_status is distinct from 'approved'))
  for update
), upd as (
  update public.ingestion_staging s
  set disposition = 'rejected',
      processed_at = now(),
      error_message = coalesce(s.error_message,
        case when p.review_status = 'rejected'
          then 'review_rejected: Foursquare refresh had reopened a rejected row'
          else 'validation_rejected: Foursquare refresh had reopened a rejected row' end)
  from picked p
  where s.id = p.id
  returning s.id, p.disposition as old_disposition, p.error_message as old_error,
            p.review_status, p.ai_validation_status, p.human
)
insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
select u.id, 'stall_resolution', 'migration:venue_staging_keep_rejection_on_refresh',
       u.old_disposition, 'rejected',
       jsonb_build_object(
         'policy', 'venue_staging_refresh_reopen:v1:' ||
           case when u.review_status = 'rejected' then 'review_rejected' else 'validation_rejected' end,
         'field', 'disposition',
         'previous_error_message', u.old_error,
         'review_status', u.review_status,
         'ai_validation_status', u.ai_validation_status,
         'human_rejection', u.human)
from upd u;

-- Group C: the venue already exists; the reopened commit can never run.
with picked as (
  select s.id, s.disposition, s.error_message, s.target_record_id
  from public.ingestion_staging s
  join public.venues v on v.id = s.target_record_id
  where s.target_table = 'venues'
    and s.source_name in ('foursquare', 'foursquare_os')
    and s.disposition = 'pending'
    and s.review_status = 'auto'
    and s.ai_validation_status = 'needs_review'
  for update of s
), upd as (
  update public.ingestion_staging s
  set disposition = 'skipped',
      processed_at = now(),
      error_message = 'already_committed: venues ' || p.target_record_id
        || '; Foursquare refresh reopened a committed row that the editorial gate then held'
  from picked p
  where s.id = p.id
  returning s.id, p.disposition as old_disposition, p.error_message as old_error, p.target_record_id
)
insert into public.ingestion_events (staging_id, venue_id, stage, actor, old_status, new_status, payload)
select u.id, u.target_record_id, 'stall_resolution', 'migration:venue_staging_keep_rejection_on_refresh',
       u.old_disposition, 'skipped',
       jsonb_build_object(
         'policy', 'venue_staging_refresh_reopen:v1:already_committed',
         'field', 'disposition',
         'previous_error_message', u.old_error)
from upd u;

do $verify$
declare
  v_bad int;
  v_probe_id uuid;
  v_msg text;
begin
  -- P1: no Foursquare venue row is pending with a rejected verdict.
  select count(*) into v_bad
  from public.ingestion_staging s
  where s.target_table = 'venues'
    and s.source_name in ('foursquare', 'foursquare_os')
    and s.disposition = 'pending'
    and (s.review_status = 'rejected'
         or (s.ai_validation_status = 'rejected' and s.review_status is distinct from 'approved'));
  if v_bad <> 0 then
    raise exception 'P1 failed: % Foursquare venue rows still pending with a rejected verdict', v_bad;
  end if;

  -- P2: no reopened committed row is held behind the editorial gate.
  select count(*) into v_bad
  from public.ingestion_staging s
  join public.venues v on v.id = s.target_record_id
  where s.target_table = 'venues'
    and s.source_name in ('foursquare', 'foursquare_os')
    and s.disposition = 'pending'
    and s.review_status = 'auto'
    and s.ai_validation_status = 'needs_review';
  if v_bad <> 0 then
    raise exception 'P2 failed: % reopened committed Foursquare rows still held', v_bad;
  end if;

  -- P3: the guard is attached and enabled.
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'public.ingestion_staging'::regclass
      and t.tgname = 'keep_staging_verdict_on_reopen'
      and t.tgenabled = 'O'
  ) then
    raise exception 'P3 failed: keep_staging_verdict_on_reopen is not attached and enabled';
  end if;

  -- P4: the guard holds. Reopen one rejected row the way the refresh does and
  -- read it back; the inner block is rolled back by its own exception.
  -- A database with no rejected venue row (a fresh CI build) gets a synthetic
  -- one, inserted inside the same block, so it is rolled back with the probe.
  -- Its target_table is 'events' so the venue staging guards leave it alone;
  -- the trigger under test does not look at target_table.
  select s.id into v_probe_id
  from public.ingestion_staging s
  where s.target_table = 'venues' and s.disposition = 'rejected' and s.review_status = 'rejected'
  limit 1;
  begin
    if v_probe_id is null then
      insert into public.ingestion_staging
        (source_type, target_table, raw_data, review_status, disposition, error_message)
      values
        ('migration_probe', 'events', '{"probe": "keep_staging_verdict_on_reopen"}'::jsonb,
         'rejected', 'rejected', 'migration probe')
      returning id into v_probe_id;
    end if;
    update public.ingestion_staging
    set disposition = 'pending', processed_at = null, error_message = null
    where id = v_probe_id;
    select 'probe:' || disposition into v_msg from public.ingestion_staging where id = v_probe_id;
    raise exception using errcode = 'P0001', message = v_msg;
  exception when sqlstate 'P0001' then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'probe:rejected' then
    raise exception 'P4 failed: a refresh-style reopen left the row at %', v_msg;
  end if;
end
$verify$;
