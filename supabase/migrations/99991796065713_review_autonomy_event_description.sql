-- Review autonomy, arm 10: event description clean-ups the verifier refused.
--
-- Measured 2026-11-30: 1,331 open description_cleanup_review findings, ~1,290 on
-- completed events. Each is an LLM rewrite that the faithfulness check refused
-- (numeric_fact_changed 547+, contact_removed, editorial_commentary, faithfulness_review)
-- or a description naming another edition (edition_conflict), or one not in English.
-- Their repair worker is capped at 50 attempts in total, so they wait for a human
-- forever.
--
-- Rule: keep the original description and accept the finding. Never applies a
-- rewrite. Exception left for a human: an UPCOMING event whose description names a
-- different edition (edition_conflict), because readers would see the wrong date.
-- Safety-gated, merged and in-flight (leased repair job) events are skipped.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy_event_description(p_batch integer default 500, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(2000, coalesce(p_batch,0)));
 v_done integer := 0; v_after jsonb; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy_event_description')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select i.* from public.event_quality_issues i join public.events e on e.id=i.event_id
  where i.status='open' and i.issue_code='description_cleanup_review'
   and i.reviewed_by is null and i.resolution is null
   and not coalesce(e.safety_gated,false) and e.duplicate_of_id is null
   and not (coalesce(e.end_date,e.start_date) >= now() and coalesce(i.evidence->'issues','[]'::jsonb) ? 'edition_conflict')
   and not exists(select 1 from api_private.event_description_jobs j
     where j.event_id=i.event_id and j.source_repair_attempted_at > now()-interval '1 hour')
  order by i.id limit v_limit for update of i skip locked
 loop
  v_done := v_done+1;
  if not p_dry_run then
   update public.event_quality_issues set status='accepted', resolved_at=now(),
    resolution='auto-autonomy:v1 original description kept; the proposed rewrite failed verification ('
     ||coalesce(i_issues.list,'')||'). No rewrite applied.'
   from (select string_agg(x,', ') list from jsonb_array_elements_text(coalesce(r.evidence->'issues','[]'::jsonb)) x) i_issues
   where id=r.id and status='open' returning to_jsonb(event_quality_issues) into v_after;
   if v_after is null then v_done := v_done-1; continue; end if;
   update public.event_quality_current set open_issue_codes=array_remove(open_issue_codes,'description_cleanup_review')
   where event_id=r.event_id;
   update api_private.event_description_jobs set state='done', updated_at=now()
   where event_id=r.event_id and state='review';
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event_quality_issue',r.id,'autonomy_event_description_kept',to_jsonb(r),v_after);
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'event_description_kept',v_done);
end $fn$;

revoke all on function api_private.run_review_autonomy_event_description(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_event_description(integer,boolean) to service_role;

select cron.schedule('review_autonomy_event_description', '3-59/5 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_event_description(500,false);');

do $verify$ begin
 if has_function_privilege('authenticated','api_private.run_review_autonomy_event_description(integer,boolean)','EXECUTE') then
  raise exception 'event description autonomy is client-callable'; end if;
 if (api_private.run_review_autonomy_event_description(5, true)->>'dry_run')::boolean is not true then
  raise exception 'event description autonomy dry run failed'; end if;
end $verify$;
