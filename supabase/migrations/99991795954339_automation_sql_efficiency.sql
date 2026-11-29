-- Preserve case fingerprints and policy decisions; remove repeated full-corpus work.

CREATE OR REPLACE FUNCTION public.refresh_admin_review_worklist()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_union text; v_count integer; v_started timestamptz:=clock_timestamp();
begin
 if not pg_try_advisory_xact_lock(hashtext('admin_review_worklist')) then
   return jsonb_build_object('skipped','already_running'); end if;
 if exists(select 1 from public.admin_automations where slug='review_worklist_refresh' and not enabled) then
  return jsonb_build_object('skipped','paused'); end if;
 perform public.repair_admin_review_mechanical(200,false);
 select string_agg(format(
 'select to_jsonb(u)||jsonb_build_object(''source_label'',%L,''risk'',coalesce(u.risk_flags->>''risk'',%L),''public_impact'',%L::boolean,''sla_hours'',%L::integer,''can_reopen'',%L::boolean) item,%L::text min_role from public.%I u where not exists(select 1 from public.admin_review_finding_codes f where f.queue_key=%L and f.subtitle_match=u.subtitle)',
 r.label,r.risk,r.public_impact,r.sla_hours,r.can_reopen,r.min_role,r.view_name,r.queue_key),' union all ' order by r.queue_key)
 into v_union from public.admin_review_sources r where active;
 if v_union is null then raise exception 'No active review sources'; end if;
 create temporary table if not exists review_worklist_refresh_ids(id uuid primary key) on commit drop;
 truncate review_worklist_refresh_ids;
 execute format($q$
 with raw as materialized (%s), venue_city_activity as materialized (
 select city_id,max(updated_at) catalogue_updated_at from public.venues
 where city_id is not null group by city_id
 ), keyed as (
 select item,min_role,public.review_case_key(item) case_key,public.review_case_family(item) family,
 case when public.review_case_family(item)='venue' then
  case when e.id is not null then jsonb_build_object('venue_name',e.venue_name,'venue_id',e.venue_id,'city_id',e.city_id,'country_id',e.country_id,
   'catalogue_updated_at',a.catalogue_updated_at) end
 when public.review_case_family(item)='city_identity' then (
  select jsonb_build_object('qid',c.wikidata_qid,'audit',c.field_provenance->'city_place_audit') from public.cities c where c.id=(item->>'entity_id')::uuid)
 else null end context from raw
 left join public.events e on public.review_case_family(raw.item)='venue' and e.id=(raw.item->>'entity_id')::uuid
 left join venue_city_activity a on a.city_id=e.city_id),
 grouped as (select md5('review-case:'||case_key)::uuid id,case_key,family,
  case when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=3 then 'admin'
       when max(case min_role when 'admin' then 3 when 'moderator' then 2 else 1 end)=2 then 'moderator' else 'editor' end required_role,
  ((jsonb_agg(item order by (item->>'queue_type'='general-review') desc,item->>'queue_type',item->>'id'))->0)||jsonb_build_object(
    'risk',case when bool_or(item->>'risk'='safety') then 'safety' when bool_or(item->>'risk'='integrity') then 'integrity' else 'routine' end) item,
  jsonb_agg(item order by item->>'queue_type',item->>'id') members,
  md5(jsonb_agg(jsonb_build_object('queue',item->>'queue_type','id',item->>'id','meta',(item->'meta')#-'{details,observed_at}','context',context) order by item->>'queue_type',item->>'id')::text) fingerprint,
  min((item->>'created_at')::timestamptz) created_at,
  max(case when jsonb_typeof(item#>'{meta,details,candidates}')='array' then jsonb_array_length(item#>'{meta,details,candidates}') else 0 end) candidate_count
 from keyed group by case_key,family), saved as (
 insert into public.admin_review_cases(id,case_key,family,stage,required_role,item,members,fingerprint,active,created_at,updated_at)
 select id,case_key,family,case when family in ('city_identity','business_link','venue') then 'research' else 'ready' end,
 required_role,item,members,fingerprint,true,created_at,now() from grouped
 on conflict(id) do update set stage=excluded.stage,required_role=excluded.required_role,item=excluded.item,members=excluded.members,
 fingerprint=excluded.fingerprint,active=true,updated_at=now()
 where row(admin_review_cases.stage,admin_review_cases.required_role,admin_review_cases.item,
  admin_review_cases.members,admin_review_cases.fingerprint,admin_review_cases.active)
 is distinct from row(excluded.stage,excluded.required_role,excluded.item,excluded.members,excluded.fingerprint,true)
 returning id)
 insert into review_worklist_refresh_ids select id from grouped
 $q$,v_union);
 get diagnostics v_count=row_count;
 update public.admin_review_cases c set active=false,updated_at=now()
 where active and not exists(select 1 from review_worklist_refresh_ids x where x.id=c.id);
 insert into public.admin_review_research_jobs(case_id,fingerprint)
 select c.id,c.fingerprint from public.admin_review_cases c
 where c.active and c.stage='research' and not exists (
   select 1 from public.admin_review_research_jobs j
   where j.case_id=c.id and j.fingerprint=c.fingerprint
 )
 on conflict(case_id) do update set fingerprint=excluded.fingerprint,status='queued',attempts=0,
   next_attempt_at=now(),lease_token=null,lease_expires_at=null,outcome='{}',updated_at=now()
 where admin_review_research_jobs.fingerprint<>excluded.fingerprint;
 perform public.process_admin_review_local_research(100);
 update public.admin_automations set last_run_at=v_started,last_run_status='success' where slug='review_worklist_refresh';
 return jsonb_build_object('cases',v_count,'elapsed_ms',extract(epoch from clock_timestamp()-v_started)*1000);
end $function$;

CREATE OR REPLACE FUNCTION api_private.run_review_automatic_resolution(p_batch integer DEFAULT 200, p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_limit integer:=greatest(0,least(500,p_batch)); v_outcome text; v_after jsonb;
 v_review_cache_ctid tid; v_liveness integer:=0; v_geo integer:=0; v_images integer:=0; v_dates integer:=0; v_pass integer:=0; v_reject integer:=0; v_retry integer:=0;
 v_commit jsonb; v_staging_ids uuid[]:='{}'; v_commit_scope text; v_recovered_ready integer:=0; v_commit_errors integer:=0; v_failed_jobs jsonb:='[]'; v_jobs uuid[]:='{}'; v_job uuid; v_committed integer:=0; v_recovered integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return '{"skipped":"paused"}'; end if;
 v_recovered:=api_private.recover_review_news_source(v_limit,p_dry_run);
 for r in select i.* from public.event_quality_issues i join public.events e on e.id=i.event_id
 where i.status='open' and i.detector='event-quality-scan' and i.issue_code='LIVENESS_STALE'
 and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null
 and e.duplicate_of_id is null
 and not coalesce(coalesce(e.end_date,e.start_date)>=now()
   and coalesce(e.status,'active')='active'
   and(e.website is not null or e.ticket_url is not null)
   and(e.last_verified_at is null or e.last_verified_at<now()-interval '7 days'),false)
 order by i.id limit v_limit for update of i,e skip locked loop
  v_review_cache_ctid:=null;
  select q.ctid into v_review_cache_ctid from public.event_quality_current q
   where q.event_id=r.event_id for update skip locked;
  if v_review_cache_ctid is null and exists(select 1 from public.event_quality_current q where q.event_id=r.event_id)
  then continue;end if;
  v_liveness:=v_liveness+1;
  if not p_dry_run then
   update public.event_quality_issues set status='resolved',resolved_at=now(),reviewed_at=null,reviewed_by=null,
    resolution='auto-policy: current event detector no longer reports this liveness finding; no liveness verification or human review is claimed.'
   where id=r.id and exists(select 1 from public.events e where e.id=r.event_id and not coalesce(coalesce(e.end_date,e.start_date)>=now()
   and coalesce(e.status,'active')='active'
   and(e.website is not null or e.ticket_url is not null)
   and(e.last_verified_at is null or e.last_verified_at<now()-interval '7 days'),false))
   returning to_jsonb(event_quality_issues) into v_after;
   if v_after is null then v_liveness:=v_liveness-1; continue; end if;
   update public.event_quality_current set
    open_issue_codes=array_remove(open_issue_codes,'LIVENESS_STALE'),
    issue_codes=array_remove(issue_codes,'LIVENESS_STALE')
   where event_id=r.event_id and ctid=v_review_cache_ctid;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event_quality_issue',r.id,'stale_liveness_finding_cleared',to_jsonb(r),v_after);
  end if;
 end loop;
 for r in select v.* from public.geo_cms_verifications v join public.cities c on c.id=v.place_id
 where v.status in ('review','stale') and c.shell_status='ghost' and c.seo_indexable=false
 and c.duplicate_of_id is null and api_private.review_inactive_city_unlinked(c.id)
 order by v.place_id limit v_limit for update of v skip locked loop
  v_geo:=v_geo+1;
  if not p_dry_run then
   update public.geo_cms_verifications set status='not_applicable',checked_at=now(),fingerprint=public.geo_cms_fingerprint(r.place_id)
    where place_id=r.place_id and api_private.review_inactive_city_unlinked(r.place_id)
    returning to_jsonb(geo_cms_verifications) into v_after;
   if v_after is null or v_after->>'status'<>'not_applicable' then v_geo:=v_geo-1; continue; end if;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('city',r.place_id,'inactive_unlinked_geography_not_applicable',to_jsonb(r),v_after);
  end if;
 end loop;
 for r in select * from public.review_queue where status='pending' and resolved_by is null and (
   review_type='CITY_IMAGE_AMBIGUOUS' and details->>'reason' in ('no_candidates','insufficient_identity_margin','asset_validation_failed','asset_already_used_by_city')
   or review_type='date_mismatch' and details->>'source'='event-agentic-enrich'
    and details->>'page' ~ '^https?://[^/]+/?$' and not details ? 'matched_event_title'
  ) order by id limit v_limit for update skip locked loop
  v_outcome:=case when r.review_type='CITY_IMAGE_AMBIGUOUS' then 'failed_image_search_discarded' else 'homepage_date_proposal_discarded' end;
  if r.review_type='CITY_IMAGE_AMBIGUOUS' then v_images:=v_images+1; else v_dates:=v_dates+1; end if;
  if not p_dry_run then
   update public.review_queue set status='rejected',resolved_at=now(),resolved_by=null,
    details=details||jsonb_build_object('auto_resolution',v_outcome,'human_reviewed',false,
     'resolution_note','Unsupported machine proposal discarded. Existing record values remain unchanged; no image or event date is verified.')
    where id=r.id returning to_jsonb(review_queue) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_queue',r.id,v_outcome,to_jsonb(r),v_after);
  end if;
 end loop;
 for r in select * from public.ingestion_staging s where target_table='news_articles' and source_name='rss-news'
  and disposition='pending' and review_status='pending_review' and reviewed_by is null and reviewed_at is null
  and review_notes is null and api_private.review_news_machine_outcome(enriched_data) is not null
  order by created_at,id limit v_limit for update skip locked loop
  v_outcome:=api_private.review_news_machine_outcome(r.enriched_data);
  if v_outcome='publish' then v_pass:=v_pass+1; else v_reject:=v_reject+1; end if;
  if not p_dry_run then
   update public.ingestion_staging set review_status=case when v_outcome='publish' then 'auto' else 'rejected' end,
    disposition=case when v_outcome='publish' then 'pending' else 'rejected' end,
    review_notes='auto-policy: apply completed quality gate '||v_outcome||'; no human review claimed',updated_at=now()
    where id=r.id returning to_jsonb(ingestion_staging) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,'completed_news_gate_'||v_outcome,to_jsonb(r),v_after);
   if v_outcome='publish' and r.job_id is not null then v_jobs:=array_append(v_jobs,r.job_id); v_staging_ids:=array_append(v_staging_ids,r.id); end if;
  end if;
 end loop;
 
 
 for r in select * from public.ingestion_staging where target_table='news_articles' and source_name='rss-news'
  and disposition='pending' and review_status='pending_review' and reviewed_by is null and reviewed_at is null and review_notes is null
  and enrichment_status='enriched' and ((enriched_data->>'quality_status'='review'
  and enriched_data->'auto_publish_blocked_reasons' ? 'empty_extraction'
  and enriched_data#>>'{quality_decision,confidence}'='0'
  and btrim(coalesce(enriched_data#>>'{quality_decision,title}','')||coalesce(enriched_data#>>'{quality_decision,cleanedBody}','')||coalesce(enriched_data#>>'{quality_decision,excerpt}',''))='')
  or (enriched_data->>'quality_status'='passed' and not enriched_data ? 'auto_publish'
   and enriched_data#>>'{quality_decision,needsManualReview}'='false')
  or (enriched_data->>'quality_status'='review'
   and enriched_data->>'quality_input_version' is distinct from 'normalized-news.2026.10.22.1'
   and enriched_data#>>'{quality_decision,confidence}'='0.3'
   and enriched_data#>>'{quality_decision,needsManualReview}'='true'
   and enriched_data#>>'{quality_decision,warnings}' like '%"llm:%')
  or (enriched_data->>'quality_status'='review'
   and enriched_data->>'quality_input_version' is distinct from 'normalized-news.2026.10.22.1'
   and enriched_data->'auto_publish_blocked_reasons'='["image_unusable"]'::jsonb
   and enriched_data#>>'{quality_decision,needsManualReview}'='false'
   and (select image_replacement_enabled from public.news_quality_settings where id=1) is true
   and coalesce(normalized_data->>'url',normalized_data->>'source_url','') !~* '^https?://'
   and coalesce(nullif(btrim(normalized_data->'urls'->>0),''),normalized_data#>>'{metadata,url}') ~* '^https?://'))
  and length(coalesce(nullif(btrim(normalized_data->>'content'),''),nullif(btrim(normalized_data->>'body'),''),nullif(btrim(normalized_data->>'markdown'),''),nullif(btrim(normalized_data->>'description'),''),''))>=80
  and coalesce((enriched_data#>>'{review_auto_retry,attempts}')::integer,0)<2
  and coalesce((enriched_data#>>'{review_auto_retry,last_at}')::timestamptz,'epoch')<now()-interval '6 hours'
  order by created_at,id limit v_limit for update skip locked loop
  v_retry:=v_retry+1;
  if not p_dry_run then
   update public.ingestion_staging set enriched_data=(enriched_data
     -'quality_status'-'quality_decision'-'auto_publish'-'auto_publish_blocked_reasons')||jsonb_build_object('review_auto_retry',jsonb_build_object(
      'attempts',coalesce((r.enriched_data#>>'{review_auto_retry,attempts}')::integer,0)+1,'last_at',now(),'reason',case when r.enriched_data->>'quality_status'='passed' then 'incomplete_legacy_gate'
 when r.enriched_data->'auto_publish_blocked_reasons'='["image_unusable"]'::jsonb then 'source_image_recovery'
 when r.enriched_data#>>'{quality_decision,confidence}'='0.3' then 'service_failure' else 'empty_extraction' end)),
    updated_at=now() where id=r.id returning to_jsonb(ingestion_staging) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ingestion_staging',r.id,case when r.enriched_data->>'quality_status'='passed' then 'incomplete_news_gate_retry_queued'
 when r.enriched_data->'auto_publish_blocked_reasons'='["image_unusable"]'::jsonb then 'news_image_recovery_retry_queued'
 when r.enriched_data#>>'{quality_decision,confidence}'='0.3' then 'news_service_failure_retry_queued' else 'empty_news_extraction_retry_queued' end,to_jsonb(r),v_after);
  end if;
 end loop;

 for r in select s.*from public.ingestion_staging s
  where s.target_table='news_articles'and s.source_name='rss-news'and s.disposition='pending'
   and s.job_id is not null and s.review_status in('auto','approved')
   and s.reviewed_by is null and s.reviewed_at is null
   and(s.review_notes is null or s.review_notes='auto-policy: apply completed quality gate publish; no human review claimed')
   and s.enrichment_status in('enriched','completed')
   and s.enriched_data#>>'{review_source_text_recovery,contract}'='news_source_text_recovery.v1'
   and s.enriched_data#>>'{review_source_text_recovery,status}'='recovered'
   and s.normalized_data#>>'{extraction_meta,recovery_contract}'='news_source_text_recovery.v1'
   and s.normalized_data#>>'{extraction_meta,applied}'='true'
   and api_private.review_news_machine_outcome(s.enriched_data)='publish'
   and exists(select 1 from public.news_quality_settings where id=1 and enabled)
   and not exists(select 1 from public.content_revisions cr where cr.source_table='ingestion_staging'and cr.source_id=s.id and cr.actor_kind='human')
  order by s.created_at,s.id limit greatest(0,v_limit-v_pass)for update of s skip locked
 loop
  v_recovered_ready:=v_recovered_ready+1;
  if not p_dry_run then
   v_jobs:=array_append(v_jobs,r.job_id);v_staging_ids:=array_append(v_staging_ids,r.id);
  end if;
 end loop;
 if not p_dry_run then
  
  v_commit_scope:=current_setting('matching.news_commit_staging_ids',true);
  perform set_config('matching.news_commit_staging_ids',(select coalesce(array_agg(id),'{}'::uuid[])::text from unnest(v_staging_ids)id
   where nullif(v_commit_scope,'')is null or id=any(nullif(v_commit_scope,'')::uuid[])),true);
  for v_job in select distinct j from unnest(v_jobs) j loop
   select to_jsonb(c) into v_commit from public.news_commit_staging_batch(v_job,null,
    least(v_limit,(select count(*)::integer from unnest(v_jobs) queued_job where queued_job=v_job))) c;
   if coalesce((v_commit->>'errors')::integer,0)>0 then
    -- Native row failures already have durable staging diagnostics. Keep them
    -- visible without rolling back unrelated repairs or successful articles.
    v_commit_errors:=v_commit_errors+(v_commit->>'errors')::integer;
    v_failed_jobs:=v_failed_jobs||jsonb_build_array(jsonb_build_object('job_id',v_job,'errors',(v_commit->>'errors')::integer));
   end if;
   -- Counters can include an insert later rolled back by a native row
   -- subtransaction. Details are appended only after a complete row succeeds.
   v_committed:=v_committed+(select count(*)::integer from jsonb_array_elements(v_commit->'details') d
     where d->>'action' in ('inserted','updated'));
  end loop;
  perform set_config('matching.news_commit_staging_ids',coalesce(v_commit_scope,''),true);
  update public.admin_automations set last_run_at=now(),last_run_status=case when v_commit_errors>0 then 'partial' else 'success' end where slug='review_automatic_resolution';
 end if;
 return api_private.enqueue_review_news_source_recovery(v_limit,p_dry_run) || api_private.reconcile_publisher_event_copy(v_limit,p_dry_run) || jsonb_build_object('source_event_formats',api_private.reconcile_source_event_formats(v_limit,p_dry_run)) || jsonb_build_object('exact_news_source_duplicates',api_private.reconcile_exact_news_source_duplicates(v_limit,p_dry_run)) || jsonb_build_object('sentidog_repeat_captures',api_private.reconcile_sentidog_repeat_captures(v_limit,p_dry_run)) || jsonb_build_object('calendar_sibling_dates',api_private.reconcile_calendar_sibling_dates(v_limit,p_dry_run)) || jsonb_build_object('audited_publisher_replays',api_private.reconcile_audited_publisher_replays(v_limit,p_dry_run)) || jsonb_build_object('dry_run',p_dry_run,'stale_liveness_findings',v_liveness,'geography_not_applicable',v_geo,'failed_image_proposals',v_images,
  'homepage_date_proposals',v_dates,'news_passed',v_pass,'news_rejected',v_reject,'news_committed',v_committed,'news_recovered_commit_ready',v_recovered_ready,'news_commit_errors',v_commit_errors,'news_commit_failed_jobs',v_failed_jobs,'extraction_retries_queued',v_retry,'news_source_content_recovered',v_recovered);
end $function$;

CREATE OR REPLACE FUNCTION public.spots_fold_batch(p_limit integer DEFAULT 300)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  v_folded integer := 0;
  v_news jsonb;
begin
  if not public.spots_fold_gate_open() then
    return jsonb_build_object('gated', true, 'folded', 0);
  end if;

  for r in
    select o.id as org_id, o.slug as org_slug, o.logo_url, to_jsonb(o) as org_row,
           v.id as venue_id, v.slug as venue_slug
    from public.organizations o
    join public.venues v on v.organization_id = o.id
    where o.duplicate_of_id is null
      and o.roles = array['venue']
      and o.claimed_by is null
      and coalesce(o.claim_status, 'unclaimed') = 'unclaimed'
      and o.legal_name is null and o.founded_at is null
      and o.editorial_hook is null and o.editorial_long is null
      and v.duplicate_of_id is null
      and not exists (select 1 from public.venues v2 where v2.organization_id = o.id and v2.id <> v.id)
      and not exists (select 1 from public.organizations d where d.duplicate_of_id = o.id)
      and not exists (select 1 from public.hotels x where x.organization_id = o.id)
      and not exists (select 1 from public.marketplace_merchants x where x.organization_id = o.id)
      and not exists (select 1 from public.marketplace_brands x where x.organization_id = o.id)
      and not exists (select 1 from public.news_sources x where x.organization_id = o.id)
      and not exists (select 1 from public.affiliate_partners x where x.organization_id = o.id)
    limit greatest(1, least(coalesce(p_limit, 300), 300))
    for update of o skip locked
  loop
    select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) into v_news
    from public.news_article_entities n
    where n.entity_type = 'organisation' and n.entity_id = r.org_id;

    insert into public.spot_fold_audit (organization_id, venue_id, org_row, moved)
    values (r.org_id, r.venue_id, r.org_row, jsonb_build_object(
      'news_article_entities', v_news,
      'logo_copied', (r.logo_url is not null
                      and exists (select 1 from public.venues where id = r.venue_id and logo_url is null)),
      'redirect_slug', case when r.org_slug is distinct from r.venue_slug then r.org_slug end));

    update public.venues set logo_url = r.logo_url
    where id = r.venue_id and logo_url is null and r.logo_url is not null;

    if r.org_slug is distinct from r.venue_slug then
      insert into public.venue_slug_redirects (old_slug, venue_id)
      values (r.org_slug, r.venue_id)
      on conflict (old_slug) do nothing;
    end if;

    -- A mention the venue already has would collide on the unique key; drop that copy.
    delete from public.news_article_entities n
    where n.entity_type = 'organisation' and n.entity_id = r.org_id
      and exists (select 1 from public.news_article_entities m
                  where m.article_id = n.article_id and m.entity_type = 'venue' and m.entity_id = r.venue_id);
    update public.news_article_entities set entity_type = 'venue', entity_id = r.venue_id
    where entity_type = 'organisation' and entity_id = r.org_id;

    update public.venues set organization_id = null where id = r.venue_id;

    delete from public.content_embeddings where content_type = 'organization' and content_id = r.org_id;
    delete from public.entity_quality_findings where entity_type = 'organization' and entity_id = r.org_id;
    delete from public.business_brand_quality_events where entity_type = 'organization' and entity_id = r.org_id;
    delete from public.governance_remediation_items where entity_type = 'organization' and entity_id = r.org_id::text;
    delete from public.geo_address_queue where entity_type = 'organization' and entity_id = r.org_id;

    delete from public.organizations where id = r.org_id;
    v_folded := v_folded + 1;
  end loop;

  return jsonb_build_object('gated', false, 'folded', v_folded);
end;
$function$;
