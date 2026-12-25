-- Staging inbox: warning-only rows stop waiting for a human (2026-12-25).
--
-- /admin/inbox?queue=staging went 105 -> 304 in three days. Measured:
--   * 179 agenda-360-ch venues + 33 visit.brussels + 6 bern-lgbt events, all
--     ai_validation_status='needs_review' with warnings only (W_NO_COORDS,
--     W_NO_CONTACT, W_SHORT_DESCRIPTION / W_NO_GEO, W_IMAGE_MISSING, thin text).
--   * The job that approves warning-only rows, review_autonomy, was OFF.
--     It auto-paused 2026-12-23 18:36 (three 110 s timeouts at batch 150).
--     99991798049644 cut the batch to 40 and reset consecutive_failures but
--     never set enabled=true, so the nightly reconciler unscheduled the cron
--     on 2026-12-24 11:30. Batch 40 measured 6.7 s on prod today (rolled back).
--   * Geocoding before validate cannot help: PHOTON_MODE=retired, so
--     pipeline-geocode answers {"paused":true} every hour (docs/geocoding.md).
--     Coordinates are filled after commit by the Overture runner. W_NO_COORDS
--     on a row with an address is a completeness gap, not a doubt.
--
-- 360.ch HOST VENUES ARE NOT VENUES. The 360-ch feed staged every /lieu/ record
-- (~540): cinemas, churches, libraries, parks, universities and city names
-- ("Genève", "Bâle", "Suisse romande"). The registry already rules that a
-- calendar's ordinary hosts stay venue_name on the event (queer-social-club
-- note in 99991797709375). 360-ch now stops staging venues; its events keep
-- venue_name + address, and link_event_venues links the ones we hold.
-- Pending 360-ch venue rows are rejected. Venue rows from event sources
-- (agenda-*, eventfrog) are also kept out of the autonomy approval, so a host
-- venue reaches `venues` only through a human. agenda-qmeet-nl-places (a
-- queer places directory) arrives with coordinates and is approved by
-- validate, so it does not depend on autonomy.
--
-- Approvals erased by dedup: pipeline-deduplicate wrote review_status='auto'
-- over an existing approval, and the review gate re-parked the row at
-- confidence 0.5. Fixed in the function; rows whose latest review event is a
-- plain approval (no contradicting note) or a rejection are restored here.
--
-- NOT done: the venues 360-ch already committed (Christ Church, Parc des
-- Bastions, Turnhalle, ... committed 2026-12-20 and 2026-12-25) stay; whether
-- to unpublish them is a separate decision.
set local lock_timeout = '5s';

-- 1. review_autonomy: event-source host venues stay with a human.
do $patch$
declare
  -- functiondef-assert-ok: the idempotency check and the anchor count must run on the same raw source that replace() rewrites and executes.
  d text := pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
  anchor text := $a$and coalesce(s.source_type,'') not in ('foursquare','user_submission')$a$;
  addition text := $b$
   and not (s.target_table='venues' and (coalesce(s.source_type,'') like 'agenda-%' or s.source_type='eventfrog'))$b$;
begin
  if position('like ''agenda-%''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'run_review_autonomy: source exclusion line not found exactly once';
  end if;
  execute replace(d, anchor, anchor || addition);
end $patch$;

-- 2. 360-ch stops staging venues.
update public.event_agenda_feeds
   set config = config || '{"stage_venues": false}'::jsonb, updated_at = now()
 where slug = '360-ch' and coalesce((config->>'stage_venues')::boolean, false);

-- 3. Pending 360-ch venue rows are rejected.
update public.ingestion_staging
   set review_status = 'rejected', disposition = 'rejected', reviewed_at = now(), updated_at = now(),
       review_notes = 'auto: 360.ch host venue (cinema, theatre, hall, park); kept as venue_name on its events, not a venue'
 where source_type = 'agenda-360-ch' and target_table = 'venues' and disposition = 'pending';

-- 4. Restore review decisions that dedup + the gate overwrote.
with latest as (
  select s.id, ev.new_status
    from public.ingestion_staging s
    cross join lateral (
      select e.new_status from public.ingestion_events e
       where e.staging_id = s.id and e.stage = 'review'
       order by e.created_at desc limit 1) ev
   where s.review_status = 'pending_review' and s.disposition = 'pending'
     and s.dedup_status is distinct from 'merge_candidate'
     -- review_autonomy approved event-source host venues before step 1 existed
     -- (re-enabled elsewhere 2026-12-25 15:51); those stay with a human.
     and not (s.target_table = 'venues' and (coalesce(s.source_type,'') like 'agenda-%' or s.source_type = 'eventfrog'))
     and (ev.new_status = 'rejected'
          or (ev.new_status = 'approved'
              and (s.review_notes is null or s.review_notes like 'auto-autonomy:v1 approved%')))
)
update public.ingestion_staging s
   set review_status = l.new_status,
       disposition = case when l.new_status = 'rejected' then 'rejected' else s.disposition end,
       updated_at = now()
  from latest l
 where s.id = l.id;

-- 5. Resume review_autonomy (rpc automation: the reconciler cannot schedule it).
update public.admin_automations
   set enabled = true, consecutive_failures = 0
 where slug = 'review_autonomy';

select cron.schedule('review_autonomy', '1-59/5 * * * *',
  'set statement_timeout=''110s''; select api_private.run_review_autonomy(40,false);');

do $verify$
declare d text := pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
begin
  if position('like ''agenda-%''' in d) = 0 or position('eventfrog' in d) = 0 then
    raise exception 'P1 failed: autonomy still approves event-source host venues';
  end if;
  -- The CI rebuild is schema-only and has no registry row; only a row that
  -- exists can be required to be enabled.
  if exists (select 1 from public.admin_automations where slug = 'review_autonomy' and not enabled) then
    raise exception 'P2 failed: review_autonomy not enabled';
  end if;
  if not exists (select 1 from cron.job where jobname = 'review_autonomy' and active
                 and command like '%run_review_autonomy(40,false)%') then
    raise exception 'P3 failed: review_autonomy cron missing';
  end if;
  if exists (select 1 from public.event_agenda_feeds where slug = '360-ch'
             and coalesce((config->>'stage_venues')::boolean, false)) then
    raise exception 'P4 failed: 360-ch still stages venues';
  end if;
  if exists (select 1 from public.ingestion_staging
             where source_type = 'agenda-360-ch' and target_table = 'venues' and disposition = 'pending') then
    raise exception 'P5 failed: 360-ch venue rows still pending';
  end if;
end $verify$;
