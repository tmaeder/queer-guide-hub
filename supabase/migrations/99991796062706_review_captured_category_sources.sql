-- Historical activity classification may use an unchanged publisher capture.
-- This evidence never establishes current operation, consent, dates or safety.
create function api_private.jev_captured_category_source(p_event uuid,p_lock boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $function$
declare e public.events; s public.event_sources;
begin
 select * into e from public.events where id=p_event;
 if not found or e.data_source is distinct from 'outxout' or e.event_type is distinct from 'other' or e.duplicate_of_id is not null
  or coalesce(e.field_provenance,'{}') ? 'event_type' then return null;end if;
 if exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
  and h.actor_kind='human' and h.changed_fields&&array['event_type','title','start_date','end_date','field_provenance'])
  or exists(select 1 from public.event_quality_issues held where held.event_id=e.id and held.issue_code='CATEGORY_UNRESOLVED'
   and (held.reviewed_by is not null or held.reviewed_at is not null or held.resolution is not null
    or coalesce(held.evidence,'{}') ?| array['manual_hold','manual_review_required']))
  or not exists(select 1 from public.event_quality_issues q where q.event_id=e.id and q.issue_code='CATEGORY_UNRESOLVED'
   and q.status='open' and q.reviewed_by is null and q.reviewed_at is null and q.resolution is null
   and not coalesce(q.evidence,'{}') ?| array['manual_hold','manual_review_required'])
 then return null;end if;
 if p_lock then
  select * into s from public.event_sources where event_id=e.id and source_slug=e.data_source
   and source_entity_id=e.external_id order by id limit 1 for share;
 else
  select * into s from public.event_sources where event_id=e.id and source_slug=e.data_source
   and source_entity_id=e.external_id order by id limit 1;
 end if;
 if not found or exists(select 1 from public.event_sources peer where peer.event_id=e.id and peer.id<>s.id)
  or s.payload_hash is distinct from encode(extensions.digest(s.payload::text,'sha256'),'hex')
  or s.source_entity_id is distinct from 'event/'||(s.payload#>>'{raw,event_slug}')
  or coalesce(s.payload#>>'{raw,event_slug}','')!~'^[a-z0-9][a-z0-9-]+$'
  or s.source_url is distinct from 'https://outxout.com/'||s.source_entity_id
  or s.payload#>>'{normalized,sourceId}' is distinct from e.external_id
  or s.payload#>>'{normalized,title}' is distinct from e.title
  or s.payload#>>'{raw,event_display_name}' is distinct from e.title
  or s.payload#>>'{normalized,metadata,source}' is distinct from 'outxout'
  or s.payload#>>'{normalized,metadata,url}' is distinct from s.source_url
  or s.payload#>>'{normalized,metadata,source_native_id}' is distinct from s.payload#>>'{raw,event_id}'
  or not coalesce(pg_input_is_valid(s.payload#>>'{raw,event_id}','uuid'),false)
  or not exists(select 1 from public.countries country where country.id=e.country_id
   and country.code=s.payload#>>'{normalized,location,country}')
  or length(btrim(coalesce(s.payload#>>'{raw,description}','')))<40
  or length(s.payload#>>'{raw,description}')>18000
 then return null;end if;
 if (case when pg_input_is_valid(s.payload#>>'{raw,start_date}','timestamptz')
  and pg_input_is_valid(s.payload#>>'{normalized,start_date}','timestamptz')
  then (s.payload#>>'{raw,start_date}')::timestamptz=e.start_date
   and (s.payload#>>'{normalized,start_date}')::timestamptz=e.start_date else false end) is not true
 then return null;end if;
 if (case when e.end_date is null then s.payload#>>'{raw,end_date}' is null and s.payload#>>'{normalized,end_date}' is null
  when pg_input_is_valid(s.payload#>>'{raw,end_date}','timestamptz') and pg_input_is_valid(s.payload#>>'{normalized,end_date}','timestamptz')
  then (s.payload#>>'{raw,end_date}')::timestamptz=e.end_date and (s.payload#>>'{normalized,end_date}')::timestamptz=e.end_date
  else false end) is not true then return null;end if;
 return jsonb_build_object('version',1,'event_id',e.id,'source_id',s.id,'payload_hash',s.payload_hash,
  'source_url',s.source_url,'retrieved_at',s.last_seen_at,'title',e.title,'start_date',e.start_date,
  'end_date',e.end_date,'country',s.payload#>>'{normalized,location,country}',
  'description',s.payload#>>'{raw,description}');
end $function$;
revoke all on function api_private.jev_captured_category_source(uuid,boolean) from public,anon,authenticated;
grant execute on function api_private.jev_captured_category_source(uuid,boolean) to service_role;

-- Include the qualified capture in the native context hash. finish_jev_review_job
-- rebuilds this locked context, refusing source changes and newly held fields.
do $patch$
declare definition text:=pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);
 anchor constant text:=$anchor$ select coalesce(jsonb_object_agg(key,case when key='publisher_sources' then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);$anchor$;
 replacement constant text:=$replacement$ if q='event-quality' and c.item#>>'{meta,issue_code}'='CATEGORY_UNRESOLVED' then
 rawrel:=rawrel||jsonb_build_object('category_source',api_private.jev_captured_category_source((e->>'id')::uuid,p_lock));
 end if;
 select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source') then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);$replacement$;
begin
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Jev source context contract changed';end if;
 execute replace(definition,anchor,replacement);
end $patch$;
