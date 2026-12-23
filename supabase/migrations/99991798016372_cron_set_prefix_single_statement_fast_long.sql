-- Drop the `SET statement_timeout` prefix from 15 more cron commands.
--
-- Follow-up to 99991798015360 (48 jobs capped at <= 120 s). These 15 set a
-- longer cap (170-300 s) or none (0), but measured 2026-12-18..23 their
-- slowest run was 6-74 s, so the 120 s server default leaves >= 45 s of
-- headroom and the SET only made the command two statements, which can stall
-- pg_cron's scheduler (libpq mode) while it runs.
--
--   job                              max s   old cap
--   event_source_quality_snapshot      74     240
--   content_graph_recompute            72     0
--   event_programme_link               72     300
--   event_gap_enrollment_image         70     170
--   kink_tag_fill                      68     300
--   city_completeness_recompute        50     300
--   existence_decision_venue           45     0
--   event_gap_enrollment_content       44     170
--   logo_identity_checks               42     240
--   existence_decision_marketplace     40     0
--   event_title_variant_dedup          32     300
--   news_safe_publish_sweep            25     0
--   event_type_title_fill              17     240
--   existence_decision_event           13     0
--   admin_automation_runs_purge         6     300
--
-- Registry first (canonical for sync_automations_to_cron), then cron.job.

create temp table _cron_single on commit drop as
select j.jobid, j.jobname,
       regexp_replace(
         regexp_replace(j.command, '^\s*set\s+statement_timeout\s*=\s*''?[0-9a-z]*''?\s*;\s*', '', 'i'),
         '\s*;?\s*$', ';') as new_cmd
from cron.job j
where j.jobname in (
    'admin_automation_runs_purge',
    'city_completeness_recompute',
    'content_graph_recompute',
    'event_gap_enrollment_content',
    'event_gap_enrollment_image',
    'event_programme_link',
    'event_source_quality_snapshot',
    'event_title_variant_dedup',
    'event_type_title_fill',
    'existence_decision_event',
    'existence_decision_marketplace',
    'existence_decision_venue',
    'kink_tag_fill',
    'logo_identity_checks',
    'news_safe_publish_sweep'
  )
  and j.command ~* '^\s*set\s+statement_timeout';

do $guard$
begin
  if exists (select 1 from _cron_single where new_cmd ~ ';.*\S' or new_cmd ~* '^\s*set\s') then
    raise exception 'cron single-statement: a rewritten command still has two statements';
  end if;
end
$guard$;

update public.admin_automations a
   set action = jsonb_set(a.action, '{command}', to_jsonb(c.new_cmd)), updated_at = now()
  from _cron_single c
 where coalesce(a.action->>'jobname', a.slug) = c.jobname
   and a.action ? 'command'
   and a.action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare r record;
begin
  for r in select jobid, new_cmd from _cron_single loop
    perform cron.alter_job(r.jobid, command => r.new_cmd);
  end loop;
end
$apply$;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad from cron.job
   where jobname in (
    'admin_automation_runs_purge',
    'city_completeness_recompute',
    'content_graph_recompute',
    'event_gap_enrollment_content',
    'event_gap_enrollment_image',
    'event_programme_link',
    'event_source_quality_snapshot',
    'event_title_variant_dedup',
    'event_type_title_fill',
    'existence_decision_event',
    'existence_decision_marketplace',
    'existence_decision_venue',
    'kink_tag_fill',
    'logo_identity_checks',
    'news_safe_publish_sweep'
   ) and command ~* '^\s*set\s';
  if v_bad > 0 then
    raise exception 'cron single-statement: % job(s) still SET-prefixed', v_bad;
  end if;
  select count(*) into v_bad from public.admin_automations
   where coalesce(action->>'jobname', slug) in (
    'admin_automation_runs_purge',
    'city_completeness_recompute',
    'content_graph_recompute',
    'event_gap_enrollment_content',
    'event_gap_enrollment_image',
    'event_programme_link',
    'event_source_quality_snapshot',
    'event_title_variant_dedup',
    'event_type_title_fill',
    'existence_decision_event',
    'existence_decision_marketplace',
    'existence_decision_venue',
    'kink_tag_fill',
    'logo_identity_checks',
    'news_safe_publish_sweep'
   ) and action->>'command' ~* '^\s*set\s';
  if v_bad > 0 then
    raise exception 'cron single-statement: % registry row(s) still SET-prefixed', v_bad;
  end if;
end
$verify$;
