-- news_category_backfill: classify recent articles nightly, not all 6.3k
-- "general" ones; drop the `SET statement_timeout = 0` prefix.
--
-- The nightly job re-ran news_category_from_text(title, content, tags) over
-- every live article still in category 'general' (~6.3k). Those stay general
-- because no keyword matches, so each night reclassified them to the same
-- answer: a rolled-back dry run on 2026-12-23 examined 1,000 in 43 s and
-- changed 0. The job took p50 266 s, max 297 s, with no time limit.
--
-- run_news_category_backfill_recent(p_days) applies the same classifier and
-- the same write as run_news_category_backfill to articles CREATED in the last
-- p_days (default 3) only, books its run on the same automation, and is what
-- the cron now calls (one statement, inside the 120 s default). The full pass
-- is unchanged: after editing the keyword rules in news_category_from_text,
-- run it by hand with `select public.run_news_category_backfill();`.

create or replace function public.run_news_category_backfill_recent(p_days integer default 3)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_automation_id uuid; v_run_id bigint; v_enabled boolean;
  v_started_at timestamptz := now();
  v_changed int := 0; v_examined int := 0;
begin
  select id, enabled into v_automation_id, v_enabled
    from public.admin_automations where slug = 'news_category_backfill';
  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'news_category_backfill', v_started_at, 'success', 0, 0)
  returning id into v_run_id;
  if v_enabled is distinct from true then
    update public.admin_automation_runs
       set finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused')
     where id = v_run_id;
    update public.admin_automations
       set last_run_at = v_started_at, last_run_status = 'paused' where id = v_automation_id;
    return jsonb_build_object('skipped', true, 'reason', 'paused');
  end if;

  create temp table _ncb_recent on commit drop as
  select id, public.news_category_from_text(title, content, tags) as cat
    from public.news_articles
   where duplicate_of_id is null
     and created_at >= now() - make_interval(days => greatest(1, p_days))
     and coalesce(category_canonical, 'general') = 'general';
  select count(*) into v_examined from _ncb_recent;

  update public.news_articles a
     set category_canonical = m.cat,
         classified_at = now(),
         enrichment_status = jsonb_set(
           coalesce(a.enrichment_status, '{}'::jsonb), array['category'],
           jsonb_build_object('via', 'keyword', 'at', now(),
                              'prev', a.category_canonical), true)
    from _ncb_recent m
   where a.id = m.id
     and m.cat is not null
     and a.category_canonical is distinct from m.cat;
  get diagnostics v_changed = row_count;

  update public.admin_automation_runs
     set finished_at = now(), items_examined = v_examined, items_changed = v_changed,
         summary = jsonb_build_object('classified', v_changed, 'examined', v_examined,
                                      'window_days', greatest(1, p_days))
   where id = v_run_id;
  update public.admin_automations
     set last_run_at = v_started_at, last_run_status = 'success' where id = v_automation_id;
  return jsonb_build_object('classified', v_changed, 'examined', v_examined);
exception when others then
  if v_run_id is not null then
    update public.admin_automation_runs
       set finished_at = now(), status = 'error', error = sqlerrm where id = v_run_id;
    update public.admin_automations
       set last_run_at = v_started_at, last_run_status = 'error' where id = v_automation_id;
  end if;
  raise;
end;
$function$;

revoke all on function public.run_news_category_backfill_recent(integer) from public, anon, authenticated;
grant execute on function public.run_news_category_backfill_recent(integer) to service_role;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_news_category_backfill_recent();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'news_category_backfill'
   and action ? 'command';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'news_category_backfill';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_news_category_backfill_recent();');
  end if;
end
$apply$;

do $verify$
begin
  if exists (select 1 from cron.job where jobname = 'news_category_backfill'
             and command <> 'SELECT public.run_news_category_backfill_recent();') then
    raise exception 'news_category_backfill cron job was not updated';
  end if;
  if has_function_privilege('anon', 'public.run_news_category_backfill_recent(integer)', 'execute') then
    raise exception 'run_news_category_backfill_recent is executable by anon';
  end if;
end
$verify$;
