-- Close city lifecycle findings as soon as the city is archived or merged, not the next morning.
--
-- run_review_autonomy_geo_nonplace (#6042) archives content-free placeholder shells via
-- archive_city_as_nonplace. The archived city is shell_status 'ghost', and _city_quality_full_profile
-- then puts it in lifecycle cohort 'archived_non_place', so CITY_LIFECYCLE_UNRESOLVED and
-- CITY_PLACEHOLDER_EXPOSED can no longer fire for it. But the only thing that closes the pending
-- review_queue finding is run_city_quality_issue_sync, which runs once a day (20 4 * * *).
-- Measured 2026-11-30 22:12 UTC: 221 of 286 open CITY_LIFECYCLE_UNRESOLVED cases pointed at cities
-- already archived as not_a_city -- correct work, left open for up to a day.
--
-- resolve_city_lifecycle_findings_for_archived() applies exactly the profile's rule for this cohort:
-- a city whose shell_status is 'ghost' or 'merged' is never 'unresolved_placeholder', so its pending
-- CITY_LIFECYCLE_UNRESOLVED / CITY_PLACEHOLDER_EXPOSED findings are stale. It resolves them with the
-- same details shape the daily sync writes, and logs each to admin_review_repairs (reason prefix
-- 'autonomy_') so review_autonomy_signals counts it. Cron */10; a one-shot call below clears today's.
-- The admin case closes on the next review_worklist_refresh (*/5). Nothing on the city is written,
-- and unarchive_city brings the finding back on the next daily sync if the shell is still unresolved.

create or replace function api_private.resolve_city_lifecycle_findings_for_archived(p_limit integer default 1000)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare v_n integer := 0;
begin
 with stale as (
  select r.id, r.entity_id, r.review_type, c.shell_status
  from public.review_queue r
  join public.cities c on c.id = r.entity_id
  where r.entity_type = 'city' and r.status = 'pending'
   and r.review_type in ('CITY_LIFECYCLE_UNRESOLVED', 'CITY_PLACEHOLDER_EXPOSED')
   and c.shell_status in ('ghost', 'merged')
  order by r.id
  limit greatest(1, least(coalesce(p_limit, 1000), 5000))
 ), done as (
  update public.review_queue r
  set status = 'resolved', resolved_at = now(),
      details = coalesce(r.details, '{}'::jsonb) || jsonb_build_object(
        'resolution', 'quality_signal_cleared', 'resolved_automatically', true,
        'resolved_by', 'resolve_city_lifecycle_findings_for_archived')
  from stale s
  where r.id = s.id
  returning s.entity_id, s.review_type, s.shell_status
 ), logged as (
  insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
  select 'city', d.entity_id, 'autonomy_city_lifecycle_archived',
   jsonb_build_object('finding', d.review_type, 'status', 'pending'),
   jsonb_build_object('finding', d.review_type, 'status', 'resolved', 'shell_status', d.shell_status)
  from done d
  returning 1
 )
 select count(*) into v_n from logged;
 return jsonb_build_object('resolved', v_n);
end $fn$;

revoke all on function api_private.resolve_city_lifecycle_findings_for_archived(integer)
 from public, anon, authenticated;

select cron.schedule('city_lifecycle_close_archived', '9-59/10 * * * *',
 'set statement_timeout=''60s''; select api_private.resolve_city_lifecycle_findings_for_archived(1000);');

select api_private.resolve_city_lifecycle_findings_for_archived(5000);

do $verify$
begin
 -- Nothing archived or merged may still carry a pending lifecycle finding.
 if exists (select 1 from public.review_queue r join public.cities c on c.id = r.entity_id
            where r.entity_type = 'city' and r.status = 'pending'
              and r.review_type in ('CITY_LIFECYCLE_UNRESOLVED', 'CITY_PLACEHOLDER_EXPOSED')
              and c.shell_status in ('ghost', 'merged')) then
  raise exception 'P1 failed: an archived city still has a pending lifecycle finding';
 end if;
 -- The rule is narrow: unarchived placeholders keep their findings.
 if position('''ghost'', ''merged''' in regexp_replace(pg_get_functiondef(
     'api_private.resolve_city_lifecycle_findings_for_archived(integer)'::regprocedure),
     '--[^' || chr(10) || ']*', '', 'g')) = 0 then
  raise exception 'P2 failed: the archived-city predicate changed';
 end if;
 if has_function_privilege('authenticated', 'api_private.resolve_city_lifecycle_findings_for_archived(integer)', 'EXECUTE')
  or has_function_privilege('anon', 'api_private.resolve_city_lifecycle_findings_for_archived(integer)', 'EXECUTE') then
  raise exception 'P3 failed: the resolver is client-callable';
 end if;
 if not exists (select 1 from cron.job where jobname = 'city_lifecycle_close_archived' and active) then
  raise exception 'P4 failed: the cron is not scheduled';
 end if;
end $verify$;
