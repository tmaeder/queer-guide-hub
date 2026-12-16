-- Replace only the importer's generic event blurbs with its published package
-- facts. Tour prose/translations, sailing dates and human changes stay intact.
create function api_private.reconcile_tour_source_descriptions(p_batch integer default 20,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $repair$
declare r record;v_description text;v_provenance jsonb;v_after jsonb;v_issue_after jsonb;
 v_limit integer:=greatest(0,least(coalesce(p_batch,0),50));v_dry boolean:=p_dry_run is distinct from false;
 v_examined integer:=0;v_changed integer:=0;v_resolved integer:=0;v_samples jsonb:='[]';
 v_actor text:=current_setting('app.actor',true);
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in execute $select$
  select i.id issue_id,i.event_id,to_jsonb(i) issue_before,to_jsonb(e) event_before,
   t.id tour_id,t.source_key,t.source_url,t.source_name,t.title,t.destinations,t.tour_type,
   t.starts_on,t.ends_on,t.duration_days,t.checked_at,md5(to_jsonb(t)::text) source_hash
  from public.event_quality_issues i
  join public.events e on e.id=i.event_id
  join public.tour_departures t on t.event_id=e.id and t.source_key=e.external_id
  join public.admin_review_cases c on c.case_key='event-quality:'||i.id::text and c.active
  where i.status='open' and i.detector='event-quality-scan' and i.issue_code='DESCRIPTION_REUSED'
   and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null
   and e.data_source='trips-tours' and e.duplicate_of_id is null and e.is_public
   and e.status='active' and e.review_status in ('approved','auto') and t.published
   and e.description=t.summary and t.summary in (
    format('Small-group trip offered by %s. See operator for the full programme.',t.source_name),
    format('LGBTQ+ travel offering listed by %s. See source for programme and booking.',t.source_name))
   and (e.website=t.source_url or e.ticket_url=t.source_url)
   and jsonb_typeof(e.field_provenance->'tour_import')='object'
   and e.field_provenance#>>'{tour_import,source_url}'=t.source_url
   and e.field_provenance#>>'{tour_import,date_precision}'='day'
   and case when pg_input_is_valid(e.field_provenance#>>'{tour_import,checked_at}','timestamptz')
    then (e.field_provenance#>>'{tour_import,checked_at}')::timestamptz=t.checked_at else false end
   and not(e.field_provenance ? 'description')
   and coalesce(e.description_i18n,'{}'::jsonb)='{}'::jsonb
   and jsonb_typeof(e.enrichment_status)='object'
   and not exists(select 1 from public.content_translations x where x.table_name='events'
    and x.record_id=e.id and x.field_name='description')
   and length(btrim(t.title)) between 1 and 240 and length(btrim(t.source_name)) between 1 and 120
   and concat_ws(' ',t.title,t.source_name,array_to_string(t.destinations,', '))!~'[<>]'
   and t.tour_type in ('group_trip','cruise','day_tour','private_trip')
   and cardinality(t.destinations)>0 and length(array_to_string(t.destinations,', '))<=1000
   and not exists(select 1 from unnest(t.destinations) d where d is null or btrim(d)='')
   and t.starts_on between date '1900-01-01' and date '2100-12-31'
   and t.ends_on between t.starts_on and date '2100-12-31'
   and t.duration_days between 1 and 365 and t.ends_on-t.starts_on+1=t.duration_days
   and i.evidence->>'fingerprint'=public.event_quality_description_fingerprint(e.description)
   and c.family='record' and c.item->>'queue_type'='event-quality'
   and c.item->>'id'=i.id::text and c.item->>'entity_id'=e.id::text and c.item->>'entity_table'='events'
   and c.item#>>'{meta,issue_code}'='DESCRIPTION_REUSED'
   and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
   and c.members->0->>'queue_type'='event-quality' and c.members->0->>'id'=i.id::text
   and not jsonb_path_exists(jsonb_build_array(c.item,c.members,e.field_provenance,e.enrichment_status,i.evidence),
    '$.** ? (exists(@.manual_hold) || exists(@.manual_review_required) || exists(@.requires_confirm) || exists(@.force_review) || exists(@.human_reviewed) || exists(@.hard_blocker))')
   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
    and h.actor_kind='human')
  order by i.id limit $1
 $select$||case when v_dry then '' else ' for update of i,e,t,c skip locked' end using v_limit
 loop
  v_examined:=v_examined+1;
  v_description:=format('%s is a %s listed by %s. Destinations: %s. Listed package dates: %s to %s (%s days).',
   r.title,case r.tour_type when 'group_trip' then 'group trip' when 'cruise' then 'cruise package'
    when 'day_tour' then 'day tour' when 'private_trip' then 'private trip' end,
   r.source_name,array_to_string(r.destinations,', '),to_char(r.starts_on,'YYYY-MM-DD'),to_char(r.ends_on,'YYYY-MM-DD'),r.duration_days);
  if v_dry then
   if jsonb_array_length(v_samples)<3 then
    v_samples:=v_samples||jsonb_build_array(jsonb_build_object('event_id',r.event_id,
     'source_url',r.source_url,'current',r.event_before->>'description','proposed',v_description));
   end if;
   continue;
  end if;
  perform set_config('app.actor','system:tour-source-description:v1',true);
  v_provenance:=(r.event_before->'field_provenance')||jsonb_build_object('tour_description_repair',jsonb_build_object(
    'source','tour_departures','source_id',r.tour_id,'source_key',r.source_key,'source_url',r.source_url,
    'source_hash',r.source_hash,'checked_at',r.checked_at,'policy','tour-source-description:v1'));
  update public.events e set description=v_description,field_provenance=v_provenance
   where e.id=r.event_id and to_jsonb(e)=r.event_before
   returning to_jsonb(e) into v_after;
  if v_after is null then raise exception 'Tour event changed during repair' using errcode='40001';end if;
  select to_jsonb(e) into v_after from public.events e where e.id=r.event_id;
  if v_after->>'description' is distinct from v_description or v_after->'field_provenance' is distinct from v_provenance
   or v_after-'description'-'field_provenance'-'updated_at'-'tags'-'enrichment_status'
    is distinct from r.event_before-'description'-'field_provenance'-'updated_at'-'tags'-'enrichment_status'
   or (v_after->'enrichment_status')-'tagging_v1'
    is distinct from (r.event_before->'enrichment_status')-'tagging_v1'
  then raise exception 'Tour repair changed unrelated event fields';end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event',r.event_id,'tour_source_description:v1',r.event_before,v_after);
  v_changed:=v_changed+1;
  -- A real description repair does not waive any remaining native finding.
  if not exists(select 1 from public.event_quality_findings(r.event_id) f where f.issue_code='DESCRIPTION_REUSED') then
   update public.event_quality_issues i set status='resolved',resolved_at=now(),
    resolution='auto-tour-source-description:v1 '||jsonb_build_object('source_url',r.source_url,
     'source_id',r.tour_id,'source_hash',r.source_hash,'checked_at',r.checked_at)::text
    where i.id=r.issue_id and to_jsonb(i)=r.issue_before returning to_jsonb(i) into v_issue_after;
   if v_issue_after is null then raise exception 'Tour finding changed during repair' using errcode='40001';end if;
   if v_issue_after-'status'-'resolved_at'-'resolution'-'updated_at'<>r.issue_before-'status'-'resolved_at'-'resolution'-'updated_at'
   then raise exception 'Tour repair changed unrelated finding fields';end if;
   update public.event_quality_current set open_issue_codes=array_remove(open_issue_codes,'DESCRIPTION_REUSED'),
    issue_codes=array_remove(issue_codes,'DESCRIPTION_REUSED') where event_id=r.event_id;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('event_quality_issue',r.issue_id,'tour_source_description_finding:v1',r.issue_before,v_issue_after);
   v_resolved:=v_resolved+1;
  end if;
 end loop;
 if v_changed>0 then perform set_config('app.actor',coalesce(v_actor,''),true);end if;
 return jsonb_build_object('dry_run',v_dry,'examined',v_examined,'descriptions_updated',v_changed,
  'findings_resolved',v_resolved,'awaiting_native_recheck',v_changed-v_resolved,'samples',v_samples);
end $repair$;
revoke all on function api_private.reconcile_tour_source_descriptions(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_tour_source_descriptions(integer,boolean) to service_role;

do $hook$
declare original text;clean text;needle text:=$needle$jsonb_build_object('dry_run',p_dry_run,'stale_liveness_findings'$needle$;
begin
 select pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,needle,'')))/length(needle)<>1
  or position('reconcile_tour_source_descriptions(' in clean)>0 then
  raise exception 'Review resolution hook changed; inspect before installing tour repair';
 end if;
 execute replace(original,needle,
  'jsonb_build_object(''tour_source_descriptions'',api_private.reconcile_tour_source_descriptions(least(v_limit,20),p_dry_run)) || '||needle);
end $hook$;
