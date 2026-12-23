-- news_trust_recompute: one daily 335 s pass -> an hourly resumable tick.
--
-- The nightly job (07:45 UTC, `SET statement_timeout = 0; SELECT
-- run_news_trust_recompute();`) examined ~16.8k articles (last 90 days) and
-- rewrote ~3.5k trust scores, each UPDATE firing ~20 news_articles triggers:
-- ~95 ms per changed row, 335 s p50. Its two-statement command could stall
-- pg_cron's scheduler (libpq mode) while it ran, and it needs more than the
-- 120 s server default, so the SET could not simply be dropped.
--
-- run_news_trust_recompute already supports a keyset slice (p_after,
-- p_max_batches) and returns last_id / done. run_news_trust_recompute_tick()
-- books its own run, resumes after the previous tick's last_id (from the run
-- summary, the same pattern as city_trust_recompute's window_hi), and does at
-- most 8 batches of 500 (measured 1.7-1.9 s per batch now; worst case ~11 s
-- when a batch's scores all changed, so <= ~90 s). Hourly, the 90-day set is
-- swept every ~4-5 h instead of once a day, and the command is one statement.

create or replace function public.run_news_trust_recompute_tick(p_max_batches integer default 8)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_automation_id uuid;
  v_enabled       boolean;
  v_run_id        bigint;
  v_started_at    timestamptz := now();
  v_prev          jsonb;
  v_after         uuid;
  r               jsonb;
begin
  select id, enabled into v_automation_id, v_enabled
    from public.admin_automations where slug = 'news_trust_recompute';

  select summary into v_prev
    from public.admin_automation_runs
   where automation_slug = 'news_trust_recompute' and status = 'success'
     and summary ? 'last_id'
   order by started_at desc limit 1;
  if v_prev is not null and coalesce((v_prev->>'done')::boolean, true) = false then
    v_after := (v_prev->>'last_id')::uuid;
  end if;

  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'news_trust_recompute', v_started_at, 'success', 0, 0)
  returning id into v_run_id;

  if v_enabled is distinct from true then
    update public.admin_automation_runs
       set finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused')
     where id = v_run_id;
    update public.admin_automations set last_run_at = v_started_at, last_run_status = 'paused'
     where id = v_automation_id;
    return jsonb_build_object('skipped', true, 'reason', 'paused');
  end if;

  r := public.run_news_trust_recompute(false, v_after, greatest(1, p_max_batches));

  update public.admin_automation_runs
     set finished_at = now(),
         items_examined = coalesce((r->>'examined')::int, 0),
         items_changed  = coalesce((r->>'rescored')::int, 0),
         summary = r || jsonb_build_object('resumed_after', v_after)
   where id = v_run_id;
  update public.admin_automations set last_run_at = v_started_at, last_run_status = 'success'
   where id = v_automation_id;
  return r;
exception when others then
  if v_run_id is not null then
    update public.admin_automation_runs set finished_at = now(), status = 'error', error = sqlerrm
     where id = v_run_id;
    update public.admin_automations set last_run_at = v_started_at, last_run_status = 'error'
     where id = v_automation_id;
  end if;
  raise;
end;
$function$;

revoke all on function public.run_news_trust_recompute_tick(integer) from public, anon, authenticated;
grant execute on function public.run_news_trust_recompute_tick(integer) to service_role;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_news_trust_recompute_tick();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'news_trust_recompute'
   and action ? 'command';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'news_trust_recompute';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_news_trust_recompute_tick();');
  end if;
end
$apply$;

select public.cron_reschedule_logged('news_trust_recompute', '19 * * * *',
  'hourly resumable tick instead of one 335 s nightly pass (2026-12-23)');

do $verify$
begin
  if exists (select 1 from cron.job where jobname = 'news_trust_recompute'
             and (command <> 'SELECT public.run_news_trust_recompute_tick();' or schedule <> '19 * * * *')) then
    raise exception 'news_trust_recompute cron job was not updated';
  end if;
  if has_function_privilege('anon', 'public.run_news_trust_recompute_tick(integer)', 'execute') then
    raise exception 'run_news_trust_recompute_tick is executable by anon';
  end if;
end
$verify$;
