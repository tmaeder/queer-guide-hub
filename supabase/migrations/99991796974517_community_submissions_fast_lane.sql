-- Community submissions sat at "processing" for 12+ hours.
--
-- Measured 2026-12-11 on 38 flyer-scan submissions made 2026-12-10 ~19:55 UTC
-- (35 events, 2 venues, 1 product). Three separate delays stacked up:
--
-- 1. The hourly stager (cm_fill_community -> source-community-submissions)
--    inserted all 38 rows in one statement, hit the 8s statement timeout
--    (function log: "staging insert failed: canceling statement due to
--    statement timeout"), failed 3 runs in a row and auto-paused at 22:20.
--    The edge function now inserts in chunks of 10 (same PR). This migration
--    re-enables the cron and runs it every 10 minutes instead of hourly: the
--    query is a cheap indexed read when there is nothing to stage.
--
-- 2. With the stager paused, the rows were staged by the 6-hourly events DAG
--    at 00:02, stamped with its pipeline_run_id. Rows staged by a live run are
--    skipped by enqueue_ingestion_domain(), and that run failed (review-gate
--    500). The 35 event rows were enqueued later; the 2 venue rows and the
--    product row never were. Part 3 below enqueues such orphans.
--
-- 3. In the event queue, claims are FIFO by enqueued_at at 2 rows per claim,
--    30 claims per hour, so 35 submissions waited behind 343 Ticketmaster /
--    Eventbrite rows (oldest 2026-12-10 06:31). A person who submitted
--    something is waiting for the result; a feed import is not. Part 1 below
--    makes the claim prefer community rows within a domain. It changes ORDER
--    only: no rate cap, batch size or eligibility condition moves.
--
-- Not fixed here, and named: venue_ingestion_queue and
-- marketplace_ingestion_queue are auto-paused (since 2026-12-06/07), so the
-- 2 venue rows and the product row are enqueued by part 3 but will not move
-- until those domains are re-enabled.

-- ---------------------------------------------------------------------------
-- 1. Claim community-submitted rows first (patched, not restated, so live
--    edits to the rest of the body survive).
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src  text := pg_get_functiondef('public.claim_ingestion_domain_queue()'::regprocedure);
  -- Anchors are counted in the CODE (comments stripped) and replaced in the
  -- full definition, so the live function keeps its comments. Requiring the
  -- same count in both refuses an anchor that a comment also contains.
  v_code text := regexp_replace(pg_get_functiondef('public.claim_ingestion_domain_queue()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_prio constant text := 'coalesce(s.source_type LIKE ''community%'',false) DESC,';
  v_a    constant text := 'ORDER BY c.last_claimed_at NULLS FIRST,q.enqueued_at,q.staging_id LIMIT 1';
  v_b    constant text := 'ORDER BY q.enqueued_at,q.staging_id LIMIT v_control.batch_size';
begin
  if position(v_prio in v_code) > 0 then
    raise notice 'claim_ingestion_domain_queue already prioritises community rows';
    return;
  end if;
  if (length(v_code) - length(replace(v_code, v_a, ''))) / length(v_a) <> 1
     or (length(v_src) - length(replace(v_src, v_a, ''))) / length(v_a) <> 1 then
    raise exception 'claim_ingestion_domain_queue: first-pick ORDER BY anchor not found exactly once';
  end if;
  if (length(v_code) - length(replace(v_code, v_b, ''))) / length(v_b) <> 1
     or (length(v_src) - length(replace(v_src, v_b, ''))) / length(v_b) <> 1 then
    raise exception 'claim_ingestion_domain_queue: batch ORDER BY anchor not found exactly once';
  end if;
  v_src := replace(v_src, v_a,
    'ORDER BY c.last_claimed_at NULLS FIRST,' || v_prio || 'q.enqueued_at,q.staging_id LIMIT 1');
  v_src := replace(v_src, v_b,
    'ORDER BY ' || v_prio || 'q.enqueued_at,q.staging_id LIMIT v_control.batch_size');
  execute v_src;
end
$patch$;

-- ---------------------------------------------------------------------------
-- 2. Stage submissions every 10 minutes, and turn the stager back on.
-- ---------------------------------------------------------------------------
update public.admin_automations
   set enabled = true,
       schedule = '*/10 * * * *',
       consecutive_failures = 0
 where slug = 'cm_fill_community';

do $sched$
declare
  v_job text;
  v_cmd text;
begin
  select coalesce(action->>'jobname', slug),
         public.admin_automation_effective_command(slug, action->>'command')
    into v_job, v_cmd
    from public.admin_automations where slug = 'cm_fill_community';
  -- Soft precondition: a fresh or CI database may not carry the registry
  -- row. Nothing to schedule there, and nothing to assert below.
  if v_cmd is null then
    raise notice 'cm_fill_community has no registry row or command; not scheduled';
    return;
  end if;
  perform cron.schedule(v_job, '*/10 * * * *', v_cmd);
end
$sched$;

-- ---------------------------------------------------------------------------
-- 3. Enqueue community rows that a finished DAG run left out of the queue.
-- ---------------------------------------------------------------------------
insert into api_private.ingestion_domain_queue (staging_id, domain)
select s.id, c.domain
  from public.ingestion_staging s
  join api_private.ingestion_domain_controls c on c.target_table = s.target_table
 where s.source_type like 'community%'
   and s.disposition in ('pending', 'approved')
   and not api_private.ingestion_run_is_live(s.pipeline_run_id)
   and not exists (select 1 from api_private.ingestion_domain_queue q where q.staging_id = s.id)
on conflict (staging_id) do nothing;

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.claim_ingestion_domain_queue()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if (length(v_src) - length(replace(v_src, 'coalesce(s.source_type LIKE ''community%'',false) DESC', '')))
     / length('coalesce(s.source_type LIKE ''community%'',false) DESC') <> 2 then
    raise exception 'P1 failed: community priority not in both claim ORDER BYs';
  end if;
  if exists (select 1 from public.admin_automations
              where slug = 'cm_fill_community' and action->>'command' is not null)
     and not exists (select 1 from cron.job j join public.admin_automations a
                   on j.jobname = coalesce(a.action->>'jobname', a.slug)
                  where a.slug = 'cm_fill_community' and a.enabled and j.active
                    and j.schedule = '*/10 * * * *'
                    and j.command like '%automation_http_post%') then
    raise exception 'P2 failed: cm_fill_community is not scheduled every 10 minutes with run tracking';
  end if;
  if exists (select 1 from public.ingestion_staging s
               join api_private.ingestion_domain_controls c on c.target_table = s.target_table
              where s.source_type like 'community%'
                and s.disposition in ('pending', 'approved')
                and not api_private.ingestion_run_is_live(s.pipeline_run_id)
                and not exists (select 1 from api_private.ingestion_domain_queue q where q.staging_id = s.id)) then
    raise exception 'P3 failed: community staging rows still missing from the queue';
  end if;
end
$verify$;
