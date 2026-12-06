-- Capture detector evidence once for both scoring and issue persistence.
CREATE OR REPLACE FUNCTION api_private.compute_event_quality_from_findings(p_event_id uuid,p_findings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  e public.events%rowtype;
  v_scope text; v_completeness int:=0; v_validity int:=100; v_linkage int:=100;
  v_provenance int:=0; v_media int:=0; v_freshness int:=0; v_overall int;
  v_codes text[]:='{}'; v_blockers text[]:='{}'; v_high int:=0; v_tier text;
  f record; v_source_url boolean:=false; v_source_row boolean:=false; v_version int:=1;
begin
  select * into e from public.events where id=p_event_id;
  if not found or e.duplicate_of_id is not null then return null; end if;
  select rubric_version into v_version from public.event_quality_rollout where singleton;
  v_scope:=case when coalesce(e.end_date,e.start_date)>=now() then 'current' else 'historical' end;

  v_completeness :=
    (case when length(btrim(e.title))>=3 then 20 else 0 end)+
    (case when length(btrim(coalesce(e.description,'')))>=80 then 20
          when length(btrim(coalesce(e.description,'')))>=20 then 10 else 0 end)+
    (case when e.city_id is not null and e.country_id is not null then 20
          when e.city_id is not null or e.country_id is not null then 10 else 0 end)+
    (case when nullif(btrim(coalesce(e.data_source,'')),'') is not null then 15 else 0 end)+
    (case when e.website is not null or e.ticket_url is not null or v_scope='historical' then 10 else 0 end)+
    (case when cardinality(coalesce(e.images,'{}'::text[]))>0 or e.logo_url is not null then 10 else 0 end)+
    (case when e.event_type<>'other' then 5 else 0 end);

  select exists(select 1 from public.event_sources s where s.event_id=e.id),
         exists(select 1 from public.event_sources s where s.event_id=e.id and s.source_url is not null)
    into v_source_row,v_source_url;
  v_provenance :=
    (case when nullif(btrim(coalesce(e.data_source,'')),'') is not null then 30 else 0 end)+
    (case when nullif(btrim(coalesce(e.external_id,'')),'') is not null or v_source_row then 30 else 0 end)+
    (case when v_source_url then 25 else 0 end)+
    (case when coalesce(e.field_provenance,'{}'::jsonb)<>'{}'::jsonb then 15 else 0 end);

  v_media := case when cardinality(coalesce(e.images,'{}'::text[]))>0 or e.logo_url is not null then 100 else 0 end;
  if v_scope='current' then
    v_freshness := (case when e.liveness_status<>'unknown' then 50 else 0 end)+
      (case when e.last_verified_at>=now()-interval '7 days' then 50 else 0 end);
  else
    v_freshness := (case when v_source_row then 60 else 0 end)+
      (case when e.last_verified_at is not null then 20 else 0 end)+
      (case when e.status='completed' then 20 else 0 end);
  end if;

  for f in select * from jsonb_to_recordset(p_findings) as finding(dimension text,issue_code text,severity text,evidence jsonb) loop
    v_codes:=array_append(v_codes,f.issue_code);
    if f.severity='critical' then v_blockers:=array_append(v_blockers,f.issue_code); end if;
    if f.severity='high' then v_high:=v_high+1; end if;
    if f.dimension='validity' then v_validity:=v_validity-case f.severity when 'critical' then 50 when 'high' then 20 when 'medium' then 10 else 5 end; end if;
    if f.dimension='linkage' then v_linkage:=v_linkage-case f.severity when 'critical' then 60 when 'high' then 30 when 'medium' then 15 else 5 end; end if;
    if f.dimension='media' then v_media:=v_media-case f.severity when 'critical' then 70 when 'high' then 30 when 'medium' then 20 else 5 end; end if;
    if f.dimension='freshness' then v_freshness:=v_freshness-case f.severity when 'critical' then 70 when 'high' then 35 when 'medium' then 15 else 5 end; end if;
  end loop;
  for f in select issue_code,severity,dimension from public.event_quality_issues
    where event_id=e.id and status='open' and detector<>'event-quality-scan'
  loop
    if not(f.issue_code=any(v_codes)) then v_codes:=array_append(v_codes,f.issue_code); end if;
    if f.severity='critical' then v_blockers:=array_append(v_blockers,f.issue_code); end if;
    if f.severity='high' then v_high:=v_high+1; end if;
    if f.dimension='media' then v_media:=v_media-case f.severity
      when 'critical' then 70 when 'high' then 30 when 'medium' then 20 else 5 end;
    end if;
  end loop;
  v_validity:=greatest(0,v_validity); v_linkage:=greatest(0,v_linkage);
  v_media:=greatest(0,v_media); v_freshness:=greatest(0,v_freshness);
  v_overall:=round(v_completeness*.20+v_validity*.25+v_linkage*.20+
    v_provenance*.15+v_media*.10+v_freshness*.10);
  v_tier:=case when cardinality(v_blockers)>0 or v_overall<70 then 'fail'
    when v_high>0 or v_overall<85 then 'warn' else 'pass' end;
  return jsonb_build_object('rubric_version',v_version,'event_scope',v_scope,
    'completeness_score',v_completeness,'validity_score',v_validity,
    'linkage_score',v_linkage,'provenance_score',v_provenance,'media_score',v_media,
    'freshness_score',v_freshness,'overall_score',v_overall,'quality_tier',v_tier,
    'issue_codes',to_jsonb(v_codes),'blocker_codes',to_jsonb(v_blockers));
end;
$function$
;
REVOKE ALL ON FUNCTION api_private.compute_event_quality_from_findings(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION api_private.compute_event_quality_from_findings(uuid,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.compute_event_quality(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
DECLARE findings jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.events WHERE id=p_event_id AND duplicate_of_id IS NULL) THEN RETURN NULL;END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(f)),'[]') INTO findings FROM public.event_quality_findings(p_event_id) f;
 RETURN api_private.compute_event_quality_from_findings(p_event_id,findings);
END $function$;
CREATE OR REPLACE FUNCTION api_private.run_event_quality_scan(p_batch integer DEFAULT 500, p_scope text DEFAULT 'all'::text, p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_findings jsonb; r record; f record; q jsonb; v_assessed int:=0; v_opened int:=0; v_resolved int:=0;
  v_just_resolved int:=0; v_obsolete_images int:=0; v_artwork_preparation jsonb;
  v_codes text[]; v_open text[]; v_hash text; v_now timestamptz:=now();
begin
  perform public.assert_admin_or_internal();
  if not pg_try_advisory_xact_lock(hashtext('event_quality_scan')) then
    return jsonb_build_object('scope',p_scope,'dry_run',p_dry_run,'skipped','already_running');
  end if;
  if p_scope not in ('all','current','historical') then raise exception 'invalid event quality scope: %',p_scope; end if;
  v_obsolete_images:=api_private.resolve_obsolete_event_image_issues(p_batch,p_scope,p_dry_run);
  v_resolved:=v_resolved+v_obsolete_images;
  for r in
    with ns as (
      select qi.event_id,
        max(greatest(qi.last_seen_at,coalesce(qi.resolved_at,'epoch'::timestamptz),
          coalesce(qi.reviewed_at,'epoch'::timestamptz))) as touched_at
      from public.event_quality_issues qi
      where qi.detector<>'event-quality-scan'
      group by qi.event_id),
    dqx as (
      select x.event_id, max(dq.created_at) as created_at
      from public.dedup_review_queue dq
      cross join lateral (values (dq.keep_id),(dq.drop_id)) x(event_id)
      where dq.entity_type='event' and dq.status='open'
      group by x.event_id)
    select e.* from public.events e left join public.event_quality_current qc on qc.event_id=e.id
      left join ns on ns.event_id=e.id left join dqx on dqx.event_id=e.id
    where e.duplicate_of_id is null
      and (p_scope='all' or (p_scope='current' and coalesce(e.end_date,e.start_date)>=now())
        or (p_scope='historical' and coalesce(e.end_date,e.start_date)<now()))
      and (qc.event_id is null or qc.input_updated_at<e.updated_at
        or ns.touched_at>qc.assessed_at
        or dqx.created_at>qc.assessed_at
        or (exists(select 1 from public.event_quality_issues qi where qi.event_id=e.id
              and qi.status='open' and qi.issue_code='DEDUP_CANDIDATE')
          and not exists(select 1 from public.dedup_review_queue dq where dq.entity_type='event'
              and dq.status='open' and e.id in (dq.keep_id,dq.drop_id)))
        or (coalesce(e.end_date,e.start_date)>=now() and qc.assessed_at<now()-interval '24 hours')
        or (coalesce(e.end_date,e.start_date)<now() and qc.assessed_at<now()-interval '30 days')
        or qc.assessed_at<greatest(
          coalesce((select max(refreshed_at) from public.event_quality_description_clusters),'epoch'::timestamptz),
          coalesce((select max(refreshed_at) from public.event_quality_image_clusters),'epoch'::timestamptz)))
    order by (qc.event_id is null) desc,e.updated_at desc,e.id limit greatest(0,least(p_batch,5000))
  loop
    if auth.uid()is null and api_private.historical_graph_artwork_scope(r.id)is not null then
      v_artwork_preparation:=public.reconcile_historical_graph_artwork(1,p_dry_run,array[r.id]);
      if coalesce((v_artwork_preparation->>'skipped')::boolean,false)
        or coalesce((v_artwork_preparation->>'events_examined')::integer,0)=0 then continue;end if;
    end if;
    select coalesce(jsonb_agg(to_jsonb(finding)),'[]') into v_findings from public.event_quality_findings(r.id) finding;
    q:=api_private.compute_event_quality_from_findings(r.id,v_findings); v_assessed:=v_assessed+1;
    if p_dry_run then continue; end if;
    v_codes:=array(select jsonb_array_elements_text(q->'issue_codes'));
    insert into public.event_quality_current(event_id,rubric_version,event_scope,
      completeness_score,validity_score,linkage_score,provenance_score,media_score,
      freshness_score,overall_score,quality_tier,issue_codes,open_issue_codes,
      blocker_codes,assessed_at,input_updated_at,details)
    values(r.id,(q->>'rubric_version')::int,q->>'event_scope',
      (q->>'completeness_score')::int,(q->>'validity_score')::int,
      (q->>'linkage_score')::int,(q->>'provenance_score')::int,
      (q->>'media_score')::int,(q->>'freshness_score')::int,(q->>'overall_score')::int,
      q->>'quality_tier',v_codes,'{}',array(select jsonb_array_elements_text(q->'blocker_codes')),
      v_now,r.updated_at,jsonb_build_object('legacy_quality_score',r.quality_score))
    on conflict(event_id) do update set rubric_version=excluded.rubric_version,
      event_scope=excluded.event_scope,completeness_score=excluded.completeness_score,
      validity_score=excluded.validity_score,linkage_score=excluded.linkage_score,
      provenance_score=excluded.provenance_score,media_score=excluded.media_score,
      freshness_score=excluded.freshness_score,overall_score=excluded.overall_score,
      quality_tier=excluded.quality_tier,issue_codes=excluded.issue_codes,
      blocker_codes=excluded.blocker_codes,assessed_at=excluded.assessed_at,
      input_updated_at=excluded.input_updated_at,details=excluded.details;

    for f in select * from jsonb_to_recordset(v_findings) as finding(dimension text,issue_code text,severity text,evidence jsonb) loop
      v_hash:=md5(f.evidence::text);
      if not exists(select 1 from public.event_quality_issues i where i.event_id=r.id
        and i.issue_code=f.issue_code and i.status='accepted' and (
          i.evidence_hash=v_hash
          or (
            -- A count-only change does not invalidate a review of the same text.
            f.issue_code='DESCRIPTION_REUSED'
            and i.detector='event-quality-scan'
            and i.dimension=f.dimension and i.severity=f.severity
            and jsonb_typeof(f.evidence->'fingerprint')='string'
            and jsonb_typeof(i.evidence->'fingerprint')='string'
            and (f.evidence->>'fingerprint') ~ '^[0-9a-f]{32}$'
            and i.evidence->>'fingerprint'=f.evidence->>'fingerprint'
            and (i.evidence-'cluster_size')=(f.evidence-'cluster_size')
          )
        )) then
        insert into public.event_quality_issues(event_id,dimension,issue_code,severity,evidence,evidence_hash,detected_at,last_seen_at)
        values(r.id,f.dimension,f.issue_code,f.severity,f.evidence,v_hash,
          case when f.issue_code='DEDUP_CANDIDATE' and f.evidence?'oldest_created_at'
            then least(v_now,(f.evidence->>'oldest_created_at')::timestamptz) else v_now end,v_now)
        on conflict(event_id,issue_code) where status='open' do update
          set dimension=excluded.dimension,severity=excluded.severity,evidence=excluded.evidence,
              evidence_hash=excluded.evidence_hash,last_seen_at=excluded.last_seen_at;
        if found then v_opened:=v_opened+1; end if;
      end if;
    end loop;
    update public.event_quality_issues set status='resolved',resolved_at=v_now,
      resolution='cleared_by_scan',reviewed_at=v_now
    where event_id=r.id and status='open' and detector='event-quality-scan'
      and not(issue_code=any(v_codes));
    get diagnostics v_just_resolved = row_count;
    v_resolved:=v_resolved+v_just_resolved;
    if auth.uid()is null then
      perform public.reconcile_historical_graph_artwork(1,false,array[r.id]);
    end if;
    select coalesce(array_agg(issue_code order by issue_code),'{}') into v_open
      from public.event_quality_issues where event_id=r.id and status='open';
    update public.event_quality_current set open_issue_codes=v_open,
      issue_codes=(select coalesce(array_agg(distinct c order by c),'{}')
        from unnest(v_codes||v_open) c)
    where event_id=r.id;
  end loop;
  return jsonb_build_object('scope',p_scope,'dry_run',p_dry_run,'assessed',v_assessed,
    'issues_seen',v_opened,'issues_resolved',v_resolved,'obsolete_image_issues_resolved',v_obsolete_images);
end;
$function$

;
DO $registry$
DECLARE job record;command_text text:='SET statement_timeout=''240s''; SELECT public.run_event_quality_scan(100,''all'',false);';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='event_quality_scan' AND (lifecycle_state='auto_paused' OR (enabled AND lifecycle_state='active'));
 IF FOUND THEN
  UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text),
   schedule='* * * * *',enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null WHERE id=job.id;
  PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),'* * * * *',public.admin_automation_effective_command(job.slug,command_text));
 END IF;
END $registry$;
