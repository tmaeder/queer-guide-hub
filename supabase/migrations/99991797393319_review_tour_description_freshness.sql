-- Quality scans use updated_at to detect edits made during an older assessment.
do $patch$
declare original text;clean text;needle text:='update public.events e set description=v_description,field_provenance=v_provenance';
begin
 select pg_get_functiondef('api_private.reconcile_tour_source_descriptions(integer,boolean)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('api_private.reconcile_tour_source_descriptions(integer,boolean)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,needle,'')))/length(needle)<>1
  or position(needle||',updated_at=now()' in clean)>0
 then raise exception 'Tour description writer changed; inspect freshness patch';end if;
 execute replace(original,needle,needle||',updated_at=now()');
end $patch$;

-- Record the actual earlier repair time, preserving later edits and all prose.
do $backfill$
declare r record;v_after jsonb;v_actor text:=current_setting('app.actor',true);
begin
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled) then return;end if;
 for r in
  with latest as materialized (
   select distinct on(entity_id) entity_id,created_at,next_value from public.admin_review_repairs
   where reason='tour_source_description:v1' order by entity_id,created_at desc
  )
  select e.id,to_jsonb(e) event_before,a.created_at repair_at from latest a
  join public.events e on e.id=a.entity_id
  join public.tour_departures t on t.event_id=e.id and t.source_key=e.external_id and t.published
  where e.data_source='trips-tours' and e.duplicate_of_id is null and e.is_public
   and e.status='active' and e.review_status in('approved','auto') and e.updated_at<a.created_at
   and e.description=a.next_value->>'description'
   and e.field_provenance->'tour_description_repair'=a.next_value#>'{field_provenance,tour_description_repair}'
   and md5(to_jsonb(t)::text)=e.field_provenance#>>'{tour_description_repair,source_hash}'
   and (e.website=t.source_url or e.ticket_url=t.source_url)
   and jsonb_typeof(e.enrichment_status)='object'
   and not jsonb_path_exists(jsonb_build_array(e.field_provenance,e.enrichment_status),
    '$.** ? (exists(@.manual_hold) || exists(@.manual_review_required) || exists(@.requires_confirm) || exists(@.force_review) || exists(@.human_reviewed) || exists(@.hard_blocker))')
   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id and h.actor_kind='human')
  order by e.id limit 500 for update of e skip locked
 loop
  perform set_config('app.actor','system:tour-source-description-freshness:v1',true);
  update public.events set updated_at=r.repair_at where id=r.id;
  select to_jsonb(e) into v_after from public.events e where e.id=r.id;
  if v_after-'updated_at' is distinct from r.event_before-'updated_at'
  then raise exception 'Tour freshness repair changed unrelated event fields';end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('event',r.id,'tour_source_description_freshness:v1',r.event_before,v_after);
  insert into api_private.event_quality_cluster_rescan(event_id) values(r.id) on conflict(event_id) do nothing;
 end loop;
 perform set_config('app.actor',coalesce(v_actor,''),true);
end $backfill$;

