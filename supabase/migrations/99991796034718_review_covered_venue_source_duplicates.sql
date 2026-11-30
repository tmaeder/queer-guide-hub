-- A listing-only import already covered by the exact saved publisher capture
-- is a duplicate, not a fresh publication or enrichment decision.
set local lock_timeout='5s';
create function api_private.reconcile_covered_venue_source_duplicates(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;after_stage jsonb;after_source jsonb;after_venue jsonb;n integer:=0;ids jsonb:='[]';
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in
 select s.id,vs.id source_id,v.id venue_id,to_jsonb(s) old_stage,to_jsonb(vs) old_source,to_jsonb(v) old_venue
from public.ingestion_staging s
join public.venue_sources vs on vs.source_slug=s.source_name and vs.source_entity_id=s.source_entity_id
join public.venues v on v.id=vs.venue_id
where s.source_name='spartacus' and s.source_type='spartacus' and s.target_table='venues' and s.entity_type='venue'
and s.disposition='pending' and s.review_status='pending_review'
and s.reviewed_by is null and s.reviewed_at is null and s.review_notes is null and s.target_record_id is null
and s.dedup_status='pending' and s.dedup_match_id is null and s.dedup_match_table is null
and coalesce(s.dedup_match_score,0)=0 and coalesce(s.dedup_details,'{}'::jsonb)='{}'::jsonb
and coalesce(s.enriched_data,'{}'::jsonb)='{}'::jsonb
and s.source_entity_id~'^[0-9]+$'
and s.raw_data-array['id','lat','lng','url','name','marker','vertical','city_slug','region_slug','country_name','country_slug']='{}'::jsonb
and s.normalized_data-array['name','tags','urls','category','location','metadata','sourceId','entityType','sourceName']='{}'::jsonb
and (s.normalized_data->'location')-array['lat','lng','city','country']='{}'::jsonb
and (s.normalized_data->'metadata')-array['id','url','marker','vertical','city_slug','data_source','region_slug','country_slug']='{}'::jsonb
and s.normalized_data->>'sourceId'=s.source_entity_id
and s.normalized_data->>'sourceName'='spartacus' and s.normalized_data->>'entityType'='venue'
and s.raw_data->>'id'=s.source_entity_id and s.normalized_data#>>'{metadata,id}'=s.source_entity_id
and s.raw_data->>'name'=s.normalized_data->>'name'
and s.raw_data->'lat'=s.normalized_data#>'{location,lat}' and s.raw_data->'lng'=s.normalized_data#>'{location,lng}'
and s.raw_data->>'country_name'=s.normalized_data#>>'{location,country}'
and s.raw_data->>'city_slug'=s.normalized_data#>>'{location,city}'
and case when pg_input_is_valid(s.raw_data->>'lat','numeric') and pg_input_is_valid(s.raw_data->>'lng','numeric')
 then (s.raw_data->>'lat')::numeric between -90 and 90 and (s.raw_data->>'lng')::numeric between -180 and 180 else false end
and s.raw_data->>'url'=vs.source_url and s.normalized_data#>>'{metadata,url}'=vs.source_url
and s.normalized_data->'urls'=jsonb_build_array(vs.source_url)
and vs.source_url~'^https://spartacus[.]gayguide[.]travel/[^?#]+$'
and strpos(vs.source_url,'/'||s.source_entity_id||'_')>0
and vs.payload_hash~'^[a-f0-9]{64}$'
and vs.payload#>>'{raw,url}'=vs.source_url and vs.payload#>>'{raw,source}'='spartacus'
and vs.payload#>>'{normalized,metadata,data_source}'='spartacus'
and (vs.payload->'normalized') @> (s.normalized_data-array['metadata','location','urls'])
and (vs.payload#>'{normalized,metadata}') @> (s.normalized_data->'metadata')
and (vs.payload#>'{normalized,metadata}') @> (s.raw_data-array['lat','lng','name','country_name'])
and vs.payload#>'{normalized,location,lat}'=s.normalized_data#>'{location,lat}'
and vs.payload#>'{normalized,location,lng}'=s.normalized_data#>'{location,lng}'
and v.duplicate_of_id is null and v.closed_at is null
and not api_private.ingestion_run_is_live(s.pipeline_run_id)
and not exists(select 1 from public.venue_sources peer where peer.source_slug=vs.source_slug and peer.source_entity_id=vs.source_entity_id and peer.id<>vs.id)
and not exists(select 1 from public.content_revisions h where h.source_table='ingestion_staging' and h.source_id=s.id and h.actor_kind='human')
and not exists(select 1 from api_private.ingestion_domain_queue q where q.staging_id=s.id and q.lease_expires_at>now())
and not exists(
 select 1 from public.admin_review_cases c
 where c.active and c.item->>'queue_type'='staging' and c.item->>'id'=s.id::text
 and (
  exists(select 1 from public.admin_review_automation_jobs j where j.case_id=c.id and j.status='running' and j.lease_expires_at>now())
  or exists(select 1 from api_private.review_source_verification_leases l where l.case_id=c.id and l.lease_expires_at>now())
 )
)

 order by s.created_at,s.id limit greatest(0,least(coalesce(p_batch,0),100)) for update of s,vs,v skip locked
 loop
  n:=n+1;ids:=ids||jsonb_build_array(r.id);
  if p_dry_run is distinct from false then continue;end if;
  update public.ingestion_staging s set disposition='skipped',target_record_id=r.venue_id,
   dedup_status='duplicate',dedup_match_id=r.venue_id,dedup_match_table='venues',dedup_match_score=1,
   dedup_details=jsonb_build_object('covered_source_capture',jsonb_build_object(
    'contract','covered_venue_source_duplicate:v1','venue_id',r.venue_id,'source_id',r.source_id,
    'source_slug','spartacus','source_entity_id',r.old_stage->>'source_entity_id',
    'url',r.old_source->>'source_url','payload_hash',r.old_source->>'payload_hash',
    'canonical_row_hash',md5(r.old_venue::text),'source_row_hash',md5(r.old_source::text),
    'human_reviewed',false,'at',now())),
   processed_at=now(),updated_at=now(),
   review_notes='auto-dedup: listing-only import is covered by the saved exact publisher capture. Canonical venue, source evidence, publication, and human-review state unchanged.'
   where s.id=r.id returning to_jsonb(s) into after_stage;
  if (after_stage-array['disposition','target_record_id','dedup_status','dedup_match_id','dedup_match_table','dedup_match_score','dedup_details','processed_at','updated_at','review_notes']) is distinct from
   (r.old_stage-array['disposition','target_record_id','dedup_status','dedup_match_id','dedup_match_table','dedup_match_score','dedup_details','processed_at','updated_at','review_notes'])
  then raise exception 'Unexpected covered venue staging mutation %',r.id;end if;
  select to_jsonb(v) into after_venue from public.venues v where v.id=r.venue_id;
  select to_jsonb(vs) into after_source from public.venue_sources vs where vs.id=r.source_id;
  if after_venue is distinct from r.old_venue or after_source is distinct from r.old_source
  then raise exception 'Covered venue or publisher capture changed %',r.venue_id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ingestion_staging',r.id,'covered_venue_source_duplicate:v1',r.old_stage,after_stage);
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'duplicate_sources',n,'staging_ids',ids);
end $fn$;
revoke all on function api_private.reconcile_covered_venue_source_duplicates(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_covered_venue_source_duplicates(integer,boolean) to service_role;

do $hook$
declare definition text;anchor text:=$anchor$jsonb_build_object('dry_run',p_dry_run,$anchor$;
begin
 definition:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic resolution return contract changed';end if;
 execute replace(definition,anchor,'jsonb_build_object(''covered_venue_source_duplicates'',api_private.reconcile_covered_venue_source_duplicates(v_limit,p_dry_run)) || '||anchor);
end $hook$;

