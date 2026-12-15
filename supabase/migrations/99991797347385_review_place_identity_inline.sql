-- Keep routine review notes optional and place identity repairs inside the queue.
set local lock_timeout='5s';
do $notes$
declare definition text; needle text := $guard$if nullif(trim(p_notes),'') is null then raise exception 'Add a review note explaining the outcome'; end if;$guard$; occurrences integer;
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 occurrences:=(length(definition)-length(replace(definition,needle,'')))/length(needle);
 if occurrences not in (0,2) then raise exception 'Routine review-note contract changed'; end if;
 definition:=replace(definition,needle,'');
 definition:=replace(definition,$guard$if nullif(trim(p_notes),'') is null then raise exception 'Add a reason for retaining this tag as utility vocabulary'; end if;$guard$,'');
 definition:=replace(definition,$guard$if p_action='reject' and nullif(trim(p_notes),'') is null then raise exception 'Add a reason for closing this feedback'; end if;$guard$,'');
 execute definition;
 definition:=regexp_replace(pg_get_functiondef('api_private.resolve_business_brand_quality_findings(bigint[],text,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 needle:=$guard$if p_action='waive' and nullif(btrim(coalesce(p_note,'')),'') is null then raise exception 'waiver note required' using errcode='22023'; end if;$guard$;
 if position(needle in definition)>0 then execute replace(definition,needle,''); end if;
 definition:=regexp_replace(pg_get_functiondef('api_private.decide_event_quality_issue(uuid,text,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 needle:=$guard$if p_decision='accepted' and nullif(btrim(coalesce(p_note,'')),'') is null then
    raise exception 'accepted dispositions require a note';
  end if;$guard$;
 if position(needle in definition)>0 then execute replace(definition,needle,''); end if;
 definition:=regexp_replace(pg_get_functiondef('api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 needle:=$guard$if c.stage='research' and not exists$guard$;
 if position(needle in definition)>0 then
  execute replace(definition,needle,$guard$if c.family<>'venue' and c.stage='research' and not exists$guard$);
 elsif position($guard$if c.family<>'venue' and c.stage='research' and not exists$guard$ in definition)=0 then
  raise exception 'Venue research gate changed';
 end if;
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_city_context(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position($field$'description',c.description$field$ in definition)=0 then
  needle:=$field$'id',c.id,'name',c.name,'country',co.name,'country_code',co.code,$field$;
  if position(needle in definition)=0 then raise exception 'City context contract changed'; end if;
  execute replace(definition,needle,$field$'description',c.description,'timezone',c.timezone,$field$||needle);
 end if;
end $notes$;

create or replace function api_private.admin_review_city_identity(
 p_case_id uuid,p_fingerprint text,p_updated_at timestamptz,p_outcome text,
 p_fields jsonb default '{}',p_target_id uuid default null,p_target_updated_at timestamptz default null,
 p_notes text default null,p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path=''
as $review$
declare
 c public.admin_review_cases; city public.cities; target public.cities;
 actor uuid:=auth.uid(); profile_id uuid; v_country_id uuid; verification jsonb; context jsonb;
 previous_value jsonb; next_value jsonb; queued boolean:=false; closed boolean:=false; linked bigint;
begin
 if actor is null or not coalesce(public.has_any_role_jwt(array['admin'::public.app_role]),false) then
  raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_outcome is null or p_outcome not in ('correct','confirm','merge','archive') then raise exception 'Choose a place outcome'; end if;
 select * into c from public.admin_review_cases where id=p_case_id and active for update;
 if not found or c.family<>'city_identity' or not coalesce(public.review_case_can_read(c.required_role),false)
  or not coalesce(public.review_case_sources_authorized(c.members),false) then raise exception 'Place case unavailable' using errcode='42501'; end if;
 if c.fingerprint is distinct from p_fingerprint then raise exception 'Place evidence changed. Reload before saving.' using errcode='40001'; end if;
 perform 1 from public.cities where id in ((c.item->>'entity_id')::uuid,p_target_id) order by id for update;
 select * into city from public.cities where id=(c.item->>'entity_id')::uuid;
 if not found or city.updated_at is distinct from p_updated_at then raise exception 'Place changed. Reload before saving.' using errcode='40001'; end if;
 if (p_outcome in ('merge','archive') or c.review_risk='safety' or c.item#>>'{risk_flags,requires_confirm}'='true' or c.item#>>'{risk_flags,confirm_may_be_required}'='true') and not coalesce(p_confirm,false) then
  raise exception 'Confirm the affected place records'; end if;
 context:=api_private.admin_review_city_context(city.id);
 previous_value:=jsonb_build_object('name',city.name,'country_id',city.country_id,'latitude',city.latitude,
  'longitude',city.longitude,'wikidata_qid',city.wikidata_qid,'shell_status',city.shell_status);
 if p_outcome='correct' then
  if p_fields is null or jsonb_typeof(p_fields)<>'object' or exists(select 1 from jsonb_object_keys(p_fields) key
   where key not in ('name','country','region_name','latitude','longitude','wikidata_qid','official_website','timezone')) then
   raise exception 'Unsupported place correction'; end if;
  v_country_id:=city.country_id;
  if p_fields ? 'country' then
   select co.id into v_country_id from public.countries co where lower(co.name)=lower(btrim(p_fields->>'country'))
    or lower(co.code)=lower(btrim(p_fields->>'country'));
   if v_country_id is null then raise exception 'Choose a recognized country'; end if;
  end if;
  if p_fields ? 'name' and nullif(btrim(p_fields->>'name'),'') is null then raise exception 'Place name is required'; end if;
  if nullif(p_fields->>'wikidata_qid','') is not null and p_fields->>'wikidata_qid' !~ '^Q[1-9][0-9]*$' then raise exception 'Use a Wikidata identifier such as Q123'; end if;
  if nullif(p_fields->>'official_website','') is not null and p_fields->>'official_website' !~ '^https?://[^[:space:]@]+$' then raise exception 'Use a valid official website URL'; end if;
  if nullif(p_fields->>'timezone','') is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=p_fields->>'timezone') then raise exception 'Timezone is invalid'; end if;
  if p_fields?'latitude' and abs(nullif(p_fields->>'latitude','')::numeric)>90 or p_fields?'longitude' and abs(nullif(p_fields->>'longitude','')::numeric)>180 then raise exception 'Coordinates are outside valid bounds'; end if;
  update public.cities set
   name=case when p_fields?'name' then btrim(p_fields->>'name') else city.name end,
   country_id=v_country_id,
   region_name=case when p_fields?'region_name' then nullif(btrim(p_fields->>'region_name'),'') else city.region_name end,
   latitude=case when p_fields?'latitude' then nullif(p_fields->>'latitude','')::numeric else city.latitude end,
   longitude=case when p_fields?'longitude' then nullif(p_fields->>'longitude','')::numeric else city.longitude end,
   wikidata_qid=case when p_fields?'wikidata_qid' then nullif(btrim(p_fields->>'wikidata_qid'),'') else city.wikidata_qid end,
   official_website=case when p_fields?'official_website' then nullif(btrim(p_fields->>'official_website'),'') else city.official_website end,
   timezone=case when p_fields?'timezone' then nullif(p_fields->>'timezone','') else city.timezone end,
   updated_at=now(),field_provenance=coalesce(city.field_provenance,'{}')||jsonb_build_object('identity_review_input',
    jsonb_build_object('at',now(),'actor_id',actor,'case_id',c.id,'fields',p_fields,'note',nullif(btrim(p_notes),'')))
   where id=city.id;
  verification:=public.geo_cms_verify(city.id);
  begin perform public.retry_admin_review_research(c.id); queued:=true;
  exception when others then queued:=false; end;
 elsif p_outcome='confirm' then
  verification:=public.geo_cms_verify(city.id);
  context:=api_private.admin_review_city_context(city.id);
  if context#>>'{geography,status}' is distinct from 'verified'
   or context#>>'{geography,checks,identity_verified}' is distinct from 'true'
   or context#>>'{geography,checks,coordinates_verified}' is distinct from 'true'
   or context#>>'{geography,checks,country_match}' is distinct from 'true'
   or context#>>'{classification,status}' is distinct from 'settlement' then
   raise exception 'Identity and location must be verified before activating this place'; end if;
  update public.cities set shell_status='real',updated_at=now() where id=city.id;
  closed:=true;
 elsif p_outcome='merge' then
  select * into target from public.cities where id=p_target_id;
  if not found or target.id=city.id or target.duplicate_of_id is not null or target.shell_status in ('ghost','merged') then
   raise exception 'Choose an active canonical city'; end if;
  if target.updated_at is distinct from p_target_updated_at then raise exception 'Target city changed. Reload before merging.' using errcode='40001'; end if;
  if target.country_id is distinct from city.country_id then raise exception 'Cities must share a country. Correct the country before merging.'; end if;
  verification:=public.merge_cities(target.id,city.id,false);
  if verification->>'ok'='false' or verification->>'error' is not null then raise exception '%',coalesce(verification->>'error','Merge was refused'); end if;
  closed:=true;
 else
  select sum(value::text::bigint) into linked from jsonb_each(coalesce(context->'relationship_counts','{}'));
  if linked is null or linked>0 then raise exception 'Move linked records to the correct city before archiving'; end if;
  verification:=public.archive_city_as_nonplace(city.id,'Reviewed unused non-settlement placeholder',jsonb_build_object('actor_id',actor,'case_id',c.id));
  if verification->>'ok' is distinct from 'true' then raise exception '%',coalesce(verification->>'error','Archive was refused'); end if;
  closed:=true;
 end if;
 select jsonb_build_object('name',name,'country_id',cities.country_id,'latitude',latitude,'longitude',longitude,
  'wikidata_qid',wikidata_qid,'shell_status',shell_status,'actor_id',actor) into next_value from public.cities where id=city.id;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('city',city.id,'human_city_identity_'||p_outcome,previous_value,next_value);
 if closed then
  select id into strict profile_id from public.profiles where user_id=actor;
  update public.review_queue q set status='resolved',resolved_by=profile_id,resolved_at=now(),
   details=coalesce(q.details,'{}')||jsonb_build_object('resolution','city_identity_'||p_outcome,'review_note',nullif(btrim(p_notes),''))
   where q.id in (select (member->>'id')::uuid from jsonb_array_elements(c.members) member
    where member->>'queue_type'='general-review' and member#>>'{meta,review_type}'='CITY_LIFECYCLE_UNRESOLVED');
  perform public.geo_cms_verify(city.id);
  update public.admin_review_cases set active=false,updated_at=now() where id=c.id;
  insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
   values('review-case',c.id,actor,case when p_outcome='archive' then 'reject' else 'approve' end,nullif(btrim(p_notes),''));
 end if;
 return jsonb_build_object('ok',true,'closed',closed,'verification',verification,'research_queued',queued,
  'updated_at',(select updated_at from public.cities where id=city.id),
  'message',case when closed then 'Place review saved.' when queued then 'Corrections saved. Verification and identity research queued; this case stays open until verified.'
   else 'Corrections saved. Review the refreshed verification below; this case stays open until verified.' end);
end $review$;

create or replace function public.admin_review_city_identity(
 p_case_id uuid,p_fingerprint text,p_updated_at timestamptz,p_outcome text,p_fields jsonb default '{}',
 p_target_id uuid default null,p_target_updated_at timestamptz default null,p_notes text default null,p_confirm boolean default false)
returns jsonb language sql security definer set search_path=''
as $function$ select api_private.admin_review_city_identity(p_case_id,p_fingerprint,p_updated_at,p_outcome,p_fields,p_target_id,p_target_updated_at,p_notes,p_confirm) $function$;
revoke all on function api_private.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean) from public,anon,authenticated;
revoke all on function public.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean) from public,anon;
grant execute on function public.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean) to authenticated;

