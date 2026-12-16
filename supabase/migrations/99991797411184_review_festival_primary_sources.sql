-- Canonical imports may record publisher evidence in event_sources rather than
-- field_provenance. Accept that existing evidence without rewriting the event.
set local lock_timeout='5s';
create function api_private.festival_primary_source_proof(p_event uuid,p_url text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare source_row public.event_sources;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_url is null or p_lock is null or p_url !~ '^https://[a-zA-Z0-9.-]+([/?#]|$)' or p_url ~ '[@[:space:]]'
 then return null;end if;
 execute $query$select x.* from public.event_sources x join public.events e on e.id=x.event_id
  where e.id=$1 and e.data_source='festival-programme' and e.field_provenance#>>'{official_source,url}' is null
   and e.programme_official and e.review_status='approved' and e.duplicate_of_id is null and e.is_public and e.safety_gated=false
   and x.is_primary and x.source_slug='festival-programme' and split_part(x.source_entity_id,'|',1)=e.parent_event_id::text
   and x.source_url ~ '^https://[a-zA-Z0-9.-]+([/?#]|$)' and x.source_url !~ '[@[:space:]]'
   and regexp_replace(lower(substring(x.source_url from '^https://([^/?#]+)')),'^www[.]','')=
    regexp_replace(lower(substring($2 from '^https://([^/?#]+)')),'^www[.]','')
   and not(coalesce(e.field_provenance->'official_source','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload->'metadata','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload->'normalized','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload->'enriched','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload#>'{normalized,metadata}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(x.payload#>'{enriched,metadata}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and coalesce(x.payload#>>'{normalized,metadata,editorial_review,decision}','')<>'hold'
   and coalesce(x.payload#>>'{enriched,metadata,editorial_review,decision}','')<>'hold'
   and not exists(select 1 from public.event_sources other where other.event_id=e.id and other.is_primary and other.id<>x.id)
  order by x.id limit 1$query$||case when p_lock then ' for share of x,e skip locked' else '' end
  into source_row using p_event,p_url;
 if source_row.id is null then return null;end if;
 return jsonb_build_object('policy','festival_primary_source:v1','source_id',source_row.id,'url',source_row.source_url,
  'source_entity_id',source_row.source_entity_id,'ledger_hash',(select md5(coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]')::text)
   from public.event_sources x where x.event_id=p_event));
end $fn$;
revoke all on function api_private.festival_primary_source_proof(uuid,text,boolean) from public,anon,authenticated;
grant execute on function api_private.festival_primary_source_proof(uuid,text,boolean) to service_role;

do $proof$
declare original text;clean text;anchor text;
 declaration text:='declare r record; case_row record; after_stage jsonb; after_case jsonb; n integer:=0; closed integer:=0;';
 projection text:='select s.id,e.id event_id,to_jsonb(s) old_stage,to_jsonb(e) old_event';
 publisher text:=$old$regexp_replace(lower(substring(s.normalized_data->>'website' from '^https://([^/?#]+)')),'^www[.]','')=
    regexp_replace(lower(substring(e.field_provenance#>>'{official_source,url}' from '^https://([^/?#]+)')),'^www[.]','')$old$;
 loop_start text:=E'loop\n  n:=n+1;';
 update_start text:=$old$update public.ingestion_staging s set disposition='skipped'$old$;
 details text:=$old$dedup_details=coalesce(s.dedup_details,'{}')||jsonb_build_object('exact_occurrence',jsonb_build_object(
    'contract','festival_occurrence_duplicate:v1','event_id',r.event_id,'at',now(),'human_reviewed',false,
    'event_fingerprint',md5(r.old_event::text),'source_entity_id',s.source_entity_id)),$old$;
 returned text:='where s.id=r.id returning to_jsonb(s) into after_stage;';
 source_guard text:='if after_stage-array';
 event_guard text:='if (select to_jsonb(e) from public.events e where e.id=r.event_id) is distinct from r.old_event';
 holds text:='and not api_private.ingestion_run_is_live(s.pipeline_run_id)';
 safety text:='not coalesce(e.safety_gated,false)';
 members text:='and jsonb_array_length(c.members)=1';
begin
 select pg_get_functiondef('api_private.reconcile_festival_occurrence_duplicates(integer,boolean)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.reconcile_festival_occurrence_duplicates(integer,boolean)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 foreach anchor in array array[declaration,projection,publisher,loop_start,update_start,details,returned,source_guard,event_guard,holds,safety,members] loop
  if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
  then raise exception 'Festival primary source contract changed: %',anchor;end if;
 end loop;
 original:=replace(original,declaration,declaration||' publisher_proof jsonb; expected_details jsonb;');
 original:=replace(original,projection,projection||',api_private.festival_primary_source_proof(e.id,s.normalized_data->>''website'') publisher_proof');
 original:=replace(original,publisher,'('||publisher||' or api_private.festival_primary_source_proof(e.id,s.normalized_data->>''website'') is not null)');
 original:=replace(original,loop_start,$new$loop
  publisher_proof:=api_private.festival_primary_source_proof(r.event_id,r.old_stage#>>'{normalized_data,website}',true);
  if publisher_proof is distinct from r.publisher_proof then continue;end if;
  n:=n+1;$new$);
 original:=replace(original,update_start,$new$expected_details:=coalesce(nullif(r.old_stage->'dedup_details','null'::jsonb),'{}')||jsonb_build_object('exact_occurrence',jsonb_build_object(
   'contract','festival_occurrence_duplicate:v1','event_id',r.event_id,'at',now(),'human_reviewed',false,
   'event_fingerprint',md5(r.old_event::text),'source_entity_id',r.old_stage->>'source_entity_id','publisher_source',publisher_proof));
  $new$||update_start);
 original:=replace(original,details,'dedup_details=expected_details,');
 original:=replace(original,returned,returned||E'\n  select to_jsonb(s) into after_stage from public.ingestion_staging s where s.id=r.id;');
 original:=replace(original,source_guard,$new$if after_stage->>'disposition' is distinct from 'skipped' or after_stage->>'target_record_id' is distinct from r.event_id::text
   or after_stage->'dedup_details' is distinct from expected_details or after_stage-array$new$);
 original:=replace(original,event_guard,event_guard||$new$
   or api_private.festival_primary_source_proof(r.event_id,r.old_stage#>>'{normalized_data,website}',true) is distinct from publisher_proof$new$);
 original:=replace(original,holds,$new$and jsonb_typeof(coalesce(s.dedup_details,'{}'))='object'
   and not(coalesce(s.normalized_data,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(s.normalized_data->'metadata','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(s.enriched_data,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and not(coalesce(s.enriched_data->'metadata','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and coalesce(s.normalized_data#>>'{metadata,editorial_review,decision}','')<>'hold'
   and coalesce(s.enriched_data#>>'{metadata,editorial_review,decision}','')<>'hold'
   $new$||holds);
 original:=replace(original,safety,'e.safety_gated=false');
 original:=replace(original,members,$new$and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
   and c.members#>>'{0,queue_type}'='staging' and c.members#>>'{0,id}'=r.id::text$new$);
 execute original;
end $proof$;
