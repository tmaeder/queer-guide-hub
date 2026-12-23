-- Resume review_autonomy, which auto-paused on 2026-12-21 07:37.
--
-- Effect of the pause (measured 2026-12-23): logo_quality_finish() only keeps
-- the current logo without a review row while review_autonomy is enabled, so
-- from 2026-12-21 every unverified logo candidate opened a review_queue row:
-- 2,394 logo_quality cases, 2,291 of them on events. They sat in the
-- "research" stage because jev skips logo cases while logo_quality_repair owns
-- them, and that worker only reaches recovery when its regular queue (3,840
-- pending) is empty. The autonomy pass is what closes them ("logo kept
-- current"), along with reused-artwork event findings, warning-only staging
-- rows and news quality checks.
--
-- Why it failed: three runs hit the 110 s statement timeout.
--   1. Approving a staging row fires enqueue_ingestion_domain(), which ran
--      dispatch_ingestion_domain_queue() (~4 s) once per row. The function
--      already honours app.ingestion_defer_dispatch; autonomy now sets it.
--      The ingestion dispatch cron still wakes the queue.
--   2. The logo block updates logo_quality_jobs by entity_id, which had no
--      index (primary key is entity_table, entity_id): 87 ms -> 0.05 ms.
--   3. A batch of 1000 costs ~190 ms per accepted event finding. Measured on
--      prod in a rolled-back transaction with 1 and 2 applied: batch 150 took
--      48 s, the news pass 13 s, 61 s together.
-- Schedule: every 15 minutes at batch 150 (was every 30 at 1000).
set lock_timeout = '5s';

create index if not exists logo_quality_jobs_entity_id_idx
  on public.logo_quality_jobs (entity_id);

do $patch$
declare
  -- functiondef-assert-ok: the idempotency check and the anchor count must run on the same raw source that replace() rewrites and executes.
  d text := pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
  anchor text := $a$ if not pg_try_advisory_xact_lock(hashtext('review_autonomy')) then return '{"skipped":"already_running"}'; end if;$a$;
begin
  if position('app.ingestion_defer_dispatch' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'run_review_autonomy: advisory-lock line not found exactly once';
  end if;
  execute replace(d, anchor, anchor || $b$
 -- Staging approvals must not each run the ingestion dispatcher (~4 s); the
 -- dispatch cron wakes the queue.
 perform set_config('app.ingestion_defer_dispatch', 'on', true);$b$);
end $patch$;

update public.admin_automations
   set enabled = true,
       consecutive_failures = 0,
       schedule = '6-59/15 * * * *',
       action = jsonb_set(action, '{args,p_batch}', '150'::jsonb)
 where slug = 'review_autonomy';

select cron.schedule('review_autonomy', '6-59/15 * * * *',
  'set statement_timeout=''110s''; select api_private.run_review_autonomy(150,false), api_private.run_review_autonomy_news(500,false);');

reset lock_timeout;

do $verify$
begin
  if position('app.ingestion_defer_dispatch' in
       regexp_replace(pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_review_autonomy does not defer the ingestion dispatch';
  end if;
  -- Only prod has the registry row; a fresh database (Critical paths) has none to enable.
  if exists (select 1 from public.admin_automations where slug = 'review_autonomy')
     and not exists (select 1 from public.admin_automations where slug = 'review_autonomy' and enabled) then
    raise exception 'review_autonomy is not enabled';
  end if;
  if not exists (select 1 from cron.job where jobname = 'review_autonomy' and active
                 and command like '%run_review_autonomy(150,false)%') then
    raise exception 'review_autonomy cron is not scheduled';
  end if;
  if not exists (select 1 from pg_indexes where indexname = 'logo_quality_jobs_entity_id_idx') then
    raise exception 'logo_quality_jobs_entity_id_idx missing';
  end if;
end $verify$;
