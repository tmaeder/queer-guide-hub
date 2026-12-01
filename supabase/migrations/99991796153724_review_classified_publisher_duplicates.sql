-- Machine-classified listing duplicates can still be covered by the saved
-- publisher capture. Require the original automatic-approval audit, exact
-- canonical identity/pin, and no extra source facts or human intervention.
set local lock_timeout='5s';

create index admin_review_repairs_staging_auto_approval_idx
 on public.admin_review_repairs(entity_id)
 where entity_type='ingestion_staging' and reason='autonomy_staging_approved';

do $patch$
declare definition text;
 old_guard text:=$old$and s.reviewed_by is null and s.reviewed_at is null and s.review_notes is null and s.target_record_id is null
and s.dedup_status='pending' and s.dedup_match_id is null and s.dedup_match_table is null
and coalesce(s.dedup_match_score,0)=0 and coalesce(s.dedup_details,'{}'::jsonb)='{}'::jsonb
and coalesce(s.enriched_data,'{}'::jsonb)='{}'::jsonb$old$;
 new_guard text:=$new$and s.reviewed_by is null and s.target_record_id is null
and (
 (s.reviewed_at is null and s.review_notes is null
  and s.dedup_status='pending' and s.dedup_match_id is null and s.dedup_match_table is null
  and coalesce(s.dedup_match_score,0)=0 and coalesce(s.dedup_details,'{}'::jsonb)='{}'::jsonb
  and coalesce(s.enriched_data,'{}'::jsonb)='{}'::jsonb)
 or
 (s.dedup_status='duplicate' and s.dedup_match_id=v.id and s.dedup_match_table='venues'
  and s.dedup_match_score=1 and s.ai_validation_status='approved'
  and s.ai_validation_result->'errors'='[]'::jsonb
  and s.enriched_data='{"review_reason":"low_confidence"}'::jsonb
  and jsonb_typeof(s.dedup_details)='object'
  and s.dedup_details-array['signals','match_type','fused_score','guards_fired','semantic_cosine']='{}'::jsonb
  and s.review_notes='auto-autonomy:v1 approved: validation passed with warnings only'
  and exists(select 1 from public.admin_review_repairs a
   where a.entity_type='ingestion_staging' and a.entity_id=s.id and a.reason='autonomy_staging_approved'
    and a.next_value->>'review_notes'=s.review_notes
    and a.next_value->'reviewed_at'=to_jsonb(s.reviewed_at)
    and a.next_value#>'{ai_validation_result,errors}'='[]'::jsonb
    and a.next_value->>'reviewed_by' is null)
  and public.city_canonical_key(v.name)=public.city_canonical_key(s.normalized_data->>'name')
  and to_jsonb(v.latitude)=s.normalized_data#>'{location,lat}'
  and to_jsonb(v.longitude)=s.normalized_data#>'{location,lng}'
  and v.country~'^[A-Z]{2}$' and v.country=vs.payload#>>'{normalized,location,country}')
)$new$;
 hash_anchor text:=$hash$and vs.payload_hash~'^[a-f0-9]{64}$'$hash$;
 city_anchor text:=$city$and s.raw_data->>'city_slug'=s.normalized_data#>>'{location,city}'$city$;
 pause_anchor text:=$pause$ if not pg_try_advisory_xact_lock(hashtext('review_automatic_resolution'))$pause$;
begin
 definition:=pg_get_functiondef('api_private.reconcile_covered_venue_source_duplicates(integer,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,old_guard,'')))/length(old_guard)<>1
 or (length(definition)-length(replace(definition,hash_anchor,'')))/length(hash_anchor)<>1
 or (length(definition)-length(replace(definition,pause_anchor,'')))/length(pause_anchor)<>1
 or (length(definition)-length(replace(definition,city_anchor,'')))/length(city_anchor)<>1
 then raise exception 'Covered publisher duplicate contract changed';end if;
 definition:=replace(definition,old_guard,new_guard);
 definition:=replace(definition,city_anchor,
  $city$and replace(s.raw_data->>'city_slug','-',' ')=replace(s.normalized_data#>>'{location,city}','-',' ')$city$);
 definition:=replace(definition,hash_anchor,hash_anchor||E'\nand encode(extensions.digest(vs.payload::text,''sha256''),''hex'')=vs.payload_hash');
 definition:=replace(definition,pause_anchor,
  $paused$ if exists(select 1 from public.automation_rule_pauses where reason='covered_venue_source_duplicate:v1')
 then return jsonb_build_object('skipped','rule_paused');end if;
$paused$||pause_anchor);
 execute definition;
end $patch$;

insert into public.automation_accuracy_rules(reason,verifier)
values('covered_venue_source_duplicate:v1','person')
on conflict(reason) do nothing;

