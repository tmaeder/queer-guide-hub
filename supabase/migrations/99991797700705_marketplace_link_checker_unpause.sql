-- Marketplace link checker: un-pause, and make its claim cheap enough not to time out.
--
-- marketplace-link-checker returned HTTP 500 at 19:00, 21:00, 22:00 and 23:00
-- on 2026-12-18, each after ~8.3 s: marketplace_claim_link_checks hit
-- PostgREST's 8 s statement timeout. Three in a row auto-paused the
-- automation, and the nightly automation_cron_sync then removed its cron job.
-- No pipeline_errors row exists for those runs, which is what places the
-- failure in the claim RPC (its error returns before the catch block).
--
-- The claim locked rows it did not need: pre_stale took FOR UPDATE ... SKIP
-- LOCKED on at least 500 rows (greatest(500, ...)) to hand out a batch of 10,
-- on a table with heavy trigger traffic. Concurrency is already handled by
-- marketplace_link_check_claims (primary key + ON CONFLICT DO NOTHING), so the
-- row locks are dropped and the sample is sized to the batch. Measured
-- 2026-12-19 off-peak: the claim took 2.1 s, its index scan 0.26 s.
--
-- Throughput: 10 listings per hourly run (~10 s each run) against ~45k stale
-- active listings. The batch goes to 40.

do $patch$
declare
  v_src text := pg_get_functiondef('public.marketplace_claim_link_checks(integer, integer, uuid)'::regprocedure);
  v_new text := v_src;
  v_lock text := E'\n    FOR UPDATE OF l SKIP LOCKED';
  v_sample_old text := 'LIMIT greatest(500, least(p_limit * 20, 4000))';
  v_sample_new text := 'LIMIT least(greatest(p_limit * 20, 100), 4000)';
begin
  if position(v_lock in v_new) = 0 and position(v_sample_new in v_new) > 0 then
    raise notice 'marketplace_claim_link_checks already patched';
    return;
  end if;
  if (length(v_new) - length(replace(v_new, v_lock, ''))) / length(v_lock) <> 2 then
    raise exception 'marketplace_claim_link_checks: expected 2 FOR UPDATE clauses';
  end if;
  if (length(v_new) - length(replace(v_new, v_sample_old, ''))) / length(v_sample_old) <> 1 then
    raise exception 'marketplace_claim_link_checks: sample LIMIT anchor not found exactly once';
  end if;
  v_new := replace(v_new, v_lock, '');
  v_new := replace(v_new, v_sample_old, v_sample_new);
  execute v_new;
end
$patch$;

update public.admin_automations
set enabled = true,
    consecutive_failures = 0,
    action = jsonb_set(action, '{job,body,batch_size}', '40'::jsonb)
where slug = 'marketplace_link_checker'
  and action -> 'job' -> 'body' ? 'batch_size';

do $cron$
begin
  if exists (select 1 from public.admin_automations where slug = 'marketplace_link_checker')
     and not exists (select 1 from cron.job where jobname = 'marketplace_link_checker') then
    perform cron.schedule(
      'marketplace_link_checker',
      (select schedule from public.admin_automations where slug = 'marketplace_link_checker'),
      $cmd$select public.job_enqueue_automation('marketplace_link_checker')$cmd$
    );
  end if;
end
$cron$;

do $verify$
declare
  v_src text := regexp_replace(
    pg_get_functiondef('public.marketplace_claim_link_checks(integer, integer, uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('FOR UPDATE' in upper(v_src)) > 0 then
    raise exception 'marketplace_claim_link_checks still takes row locks';
  end if;
  if position('ON CONFLICT DO NOTHING' in upper(v_src)) = 0 then
    raise exception 'marketplace_claim_link_checks lost its claim-table conflict guard';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'marketplace_link_checker')
     and not exists (select 1 from cron.job where jobname = 'marketplace_link_checker' and active) then
    raise exception 'marketplace_link_checker has no active cron job';
  end if;
end
$verify$;
