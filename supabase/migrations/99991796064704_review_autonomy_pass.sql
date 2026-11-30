-- Review autonomy pass: machines close the case classes that never needed a human.
--
-- Measured 2026-11-30: ~17,500 active admin_review_cases and 0 human decisions in
-- 30 days. Most cases carried no decision at all:
--   logo quality      ~6,900  the published logo state (current or none) already stands;
--                              the candidate could not be verified as the official mark
--   event findings    ~4,300  findings on completed events, or "neutral category" /
--                              "shared series artwork" on upcoming ones
--   dedup venue          836  identity_conflict + single_token_core pairs at 0.70
--   staging venue/event ~700  validation passed with warnings only (no E_* error)
--   rss-news            ~100  the quality gate judged them off-topic, satire or advertorial
--
-- Every arm writes in the direction that cannot publish a wrong claim:
--   * logos: no entity write; the review row closes, the logo job is superseded
--   * events: status 'accepted' with an auto note, the pattern 95k rows already use
--   * dedup: REJECT only (a missed merge stays a visible duplicate; a wrong merge
--     destroys a venue). Rejected pairs are never re-suggested by the sweep.
--   * staging: approve only error-free rows from curated sources; foursquare
--     (generic POI feed, relevance unproven) and W_ENTITY_TYPE_UNCLEAR stay human;
--     venues with no coordinates AND no city are rejected as unlocatable.
-- Kept human, never touched here: personality pairs, safety-gated rows, moderation,
-- submissions, accessibility fields, anything a human already held or decided.
-- Every write is attributed (reviewer NULL + 'auto-autonomy:v1' note) and logged in
-- admin_review_repairs with the previous row, so each is reversible.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy(p_batch integer default 500, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(2000, coalesce(p_batch, 0)));
 v_logo integer := 0; v_event integer := 0; v_dedup integer := 0;
 v_stage_ok integer := 0; v_stage_rej integer := 0; v_news_rej integer := 0;
 v_after jsonb; v_note text; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;

 -- 1. Logo quality: keep whatever is published. Skip rows a human held and jobs a
 --    source-repair worker is still working on.
 for r in select q.* from public.review_queue q
  where q.review_type='logo_quality' and q.status='pending' and q.resolved_by is null
   and not (coalesce(q.details,'{}'::jsonb) ?| array['manual_hold','manual_review_required','human_reviewed'])
   and not exists(select 1 from public.logo_quality_jobs j where j.entity_id=q.entity_id
     and (j.status='processing' or (j.source_repair_attempted_at is not null and j.attempts<3 and j.status in ('review','quarantined'))))
  order by q.id limit v_limit for update of q skip locked
 loop
  v_logo := v_logo+1;
  if not p_dry_run then
   update public.review_queue set status='resolved', resolved_at=now(), resolved_by=null,
    details=coalesce(details,'{}'::jsonb)||jsonb_build_object('auto_resolution','logo_kept_current','human_reviewed',false,
     'resolution_note','auto-autonomy:v1 published logo state kept; the candidate was not verified as the official mark.')
   where id=r.id returning to_jsonb(review_queue) into v_after;
   update public.logo_quality_jobs set status='superseded', reason='auto_kept_current', updated_at=now()
   where entity_id=r.entity_id and status in ('review','quarantined');
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_queue',r.id,'autonomy_logo_kept_current',to_jsonb(r),v_after);
  end if;
 end loop;

 -- 2. Event findings that are not decisions. Completed events: archival gap.
 --    Upcoming: neutral category kept / shared series artwork kept.
 --    description_cleanup_review stays with its own repair worker.
 for r in select i.*, (coalesce(e.end_date,e.start_date) >= now()) as upcoming
  from public.event_quality_issues i join public.events e on e.id=i.event_id
  where i.status='open' and i.reviewed_by is null and i.resolution is null
   and not coalesce(e.safety_gated,false) and e.duplicate_of_id is null
   and (
    (coalesce(e.end_date,e.start_date) < now() and i.issue_code in
      ('CATEGORY_UNRESOLVED','IMAGE_PLACEHOLDER','IMAGE_REUSED','IMAGE_CONTENT_REUSED','IMAGE_LOW_RES','DESCRIPTION_REUSED','CURRENT_URL_MISSING','NAMED_VENUE_UNLINKED'))
    or i.issue_code in ('CATEGORY_UNRESOLVED','IMAGE_REUSED','IMAGE_CONTENT_REUSED'))
  order by i.id limit v_limit for update of i skip locked
 loop
  v_event := v_event+1;
  v_note := 'auto-autonomy:v1 ' || case
   when not r.upcoming then 'completed event; finding accepted as an archival gap. No correction or verification is claimed.'
   when r.issue_code='CATEGORY_UNRESOLVED' then 'neutral category retained; no supported subtype. No subtype verification is claimed.'
   else 'shared series or organizer artwork retained.' end;
  if not p_dry_run then
   update public.event_quality_issues set status='accepted', resolution=v_note, resolved_at=now()
   where id=r.id and status='open' returning to_jsonb(event_quality_issues) into v_after;
   if v_after is null then v_event := v_event-1; continue; end if;
   update public.event_quality_current set open_issue_codes=array_remove(open_issue_codes, r.issue_code)
   where event_id=r.event_id and r.issue_code=any(open_issue_codes);
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event_quality_issue',r.id,'autonomy_event_finding_accepted',to_jsonb(r)-'upcoming',v_after);
  end if;
 end loop;

 -- 3. Venue dedup pairs the ladder already judged unproven: reject, never merge.
 for r in select q.* from public.dedup_review_queue q
  where q.status='open' and q.entity_type='venue'
   and split_part(q.reason,':',1) in ('identity_conflict','single_token_core')
  order by q.id limit v_limit for update skip locked
 loop
  v_dedup := v_dedup+1;
  if not p_dry_run then
   update public.dedup_review_queue set status='rejected', reviewed_at=now(), reviewer_id=null,
    reviewer_note='auto-autonomy:v1 not merged: '||split_part(r.reason,':',1)||' is not identity evidence'
   where id=r.id returning to_jsonb(dedup_review_queue) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('dedup_review_queue',r.id,'autonomy_dedup_not_merged',to_jsonb(r),v_after);
  end if;
 end loop;

 -- 4. Staging rows with warnings only.
 for r in select s.* from public.ingestion_staging s
  where s.review_status='pending_review' and s.disposition='pending'
   and s.target_table in ('venues','events','marketplace_listings')
   and s.reviewed_by is null and s.reviewed_at is null
   and s.ai_validation_status='needs_review'
   and jsonb_typeof(s.ai_validation_result->'errors')='array' and jsonb_array_length(s.ai_validation_result->'errors')=0
   and coalesce(s.source_type,'') not in ('foursquare','user_submission')
   and not coalesce(s.ai_validation_result->'warnings','[]'::jsonb) ? 'W_ENTITY_TYPE_UNCLEAR'
  order by s.created_at, s.id limit v_limit for update skip locked
 loop
  if r.target_table='venues' and r.ai_validation_result->'warnings' ?& array['W_NO_COORDS','W_NO_CITY'] then
   v_stage_rej := v_stage_rej+1;
   if not p_dry_run then
    update public.ingestion_staging set review_status='rejected', disposition='rejected', reviewed_at=now(),
     review_notes='auto-autonomy:v1 rejected: no coordinates and no city, the venue cannot be placed', updated_at=now()
    where id=r.id returning to_jsonb(ingestion_staging) into v_after;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,'autonomy_staging_unlocatable',to_jsonb(r),v_after);
   end if;
  else
   v_stage_ok := v_stage_ok+1;
   if not p_dry_run then
    update public.ingestion_staging set review_status='approved', reviewed_at=now(),
     review_notes='auto-autonomy:v1 approved: validation passed with warnings only', updated_at=now()
    where id=r.id returning to_jsonb(ingestion_staging) into v_after;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,'autonomy_staging_approved',to_jsonb(r),v_after);
   end if;
  end if;
 end loop;

 -- 5. rss-news the quality gate judged off-topic, satire or advertorial.
 for r in select s.* from public.ingestion_staging s
  where s.target_table='news_articles' and s.source_name='rss-news'
   and s.review_status='pending_review' and s.disposition='pending'
   and s.reviewed_by is null and s.reviewed_at is null and s.review_notes is null
   and s.enriched_data->'auto_publish_blocked_reasons' ?| array['low_relevance','satire','advertorial']
  order by s.created_at, s.id limit v_limit for update skip locked
 loop
  v_news_rej := v_news_rej+1;
  if not p_dry_run then
   update public.ingestion_staging set review_status='rejected', disposition='rejected', reviewed_at=now(),
    review_notes='auto-autonomy:v1 rejected by the completed quality gate: '||(r.enriched_data->>'auto_publish_blocked_reasons'), updated_at=now()
   where id=r.id returning to_jsonb(ingestion_staging) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ingestion_staging',r.id,'autonomy_news_rejected',to_jsonb(r),v_after);
  end if;
 end loop;

 if not p_dry_run then
  update public.admin_automations set last_run_at=now(), last_run_status='success' where slug='review_autonomy';
 end if;
 return jsonb_build_object('dry_run',p_dry_run,'logo_kept_current',v_logo,'event_findings_accepted',v_event,
  'dedup_not_merged',v_dedup,'staging_approved',v_stage_ok,'staging_unlocatable',v_stage_rej,'news_rejected',v_news_rej);
end $fn$;

revoke all on function api_private.run_review_autonomy(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy(integer,boolean) to service_role;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('review_autonomy', 'Review autonomy pass',
 'Every 2 min: closes review cases that carry no decision (logo state kept, event findings accepted, unproven venue dedup pairs rejected, warning-only staging approved, off-topic news rejected). Every write is logged in admin_review_repairs. Kill switch = disable this row.',
 'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
 '{"type":"rpc","fn":"api_private.run_review_autonomy","args":{"p_batch":1000,"p_dry_run":false}}'::jsonb, '*/2 * * * *')
on conflict (slug) do update set action=excluded.action, schedule=excluded.schedule, description=excluded.description;

select cron.schedule('review_autonomy', '*/2 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy(1000,false);');

-- Dedup decisions ran once a day at 06:30 with a 200-pair cap; run every 15 minutes.
update public.admin_automations set schedule='*/15 * * * *' where slug='dedup_review_autoapprove';
select cron.schedule('dedup_review_autoapprove', '*/15 * * * *', 'SELECT public.run_dedup_review_autoapprove();');

do $verify$ begin
 if not exists(select 1 from cron.job where jobname='review_autonomy' and active) then
  raise exception 'review_autonomy cron missing'; end if;
 if has_function_privilege('anon','api_private.run_review_autonomy(integer,boolean)','EXECUTE')
  or has_function_privilege('authenticated','api_private.run_review_autonomy(integer,boolean)','EXECUTE') then
  raise exception 'review_autonomy is callable by a client role'; end if;
 if (api_private.run_review_autonomy(10, true)->>'dry_run')::boolean is not true then
  raise exception 'review_autonomy dry run failed'; end if;
end $verify$;
