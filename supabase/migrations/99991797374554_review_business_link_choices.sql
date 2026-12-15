-- Offer direct decisions for business links, including profiles without a
-- second business. Keeping profiles changes only the scoped quality finding.
set local lock_timeout='5s';

do $context$
declare definition text; anchor text;
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_business_merge_context(uuid)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position($a$'roles',o.roles$a$ in definition)=0 then
  anchor:=$a$'name',o.name,'city',oc.name$a$;
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Business role context changed';end if;
  definition:=replace(definition,anchor,$a$'name',o.name,'roles',o.roles,'city',oc.name$a$);
 end if;
 if position($a$'updated_at',k.updated_at$a$ in definition)=0 then
  anchor:=$a$'previous_venue',case when d.id is not null then jsonb_build_object('name',d.name$a$;
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Previous venue context changed';end if;
  definition:=replace(definition,anchor,$a$'previous_venue',case when d.id is not null then jsonb_build_object('id',d.id,'updated_at',d.updated_at,'name',d.name$a$);
  anchor:=$a$'surviving_venue',case when k.id is not null then jsonb_build_object('name',k.name$a$;
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Surviving venue context changed';end if;
  definition:=replace(definition,anchor,$a$'surviving_venue',case when k.id is not null then jsonb_build_object('id',k.id,'updated_at',k.updated_at,'name',k.name$a$);
 end if;
 if position($a$'country',(select country.name$a$ in definition)=0 then
  anchor:=$a$'city',kc.name,'address'$a$;
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Venue country context changed';end if;
  definition:=replace(definition,anchor,$a$'city',kc.name,'country',(select country.name from public.countries country where country.id=k.country_id),'address'$a$);
 end if;
 foreach anchor in array array[$a$'roles',o.roles$a$,$a$'updated_at',ko.updated_at$a$,$a$'updated_at',k.updated_at$a$] loop
  if position(anchor||',''safety_gated''' in definition)=0 then
   if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Business protection context changed';end if;
   definition:=replace(definition,anchor,anchor||',''safety_gated'','||case
    when anchor like '%ko.updated_at%' then 'ko.safety_gated'
    when anchor like '%k.updated_at%' then 'k.safety_gated'
    else 'o.safety_gated' end);
  end if;
 end loop;
 execute definition;
end $context$;

create or replace function api_private.admin_review_business_link_choice(
 p_case_id uuid,p_fingerprint text,p_updated_at timestamptz,p_target_id uuid,p_target_updated_at timestamptz,
 p_outcome text,p_source_url text,p_notes text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare c public.admin_review_cases; source public.organizations; target public.organizations; venue public.venues;
 finding public.entity_quality_findings; member jsonb; context jsonb; decision jsonb; actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(public.has_any_role_jwt(array['admin'::public.app_role]),false) then
  raise exception 'Administrator access required' using errcode='42501';end if;
 if p_outcome is null or p_outcome not in ('link_venue','independent','separate') then raise exception 'Choose a business link outcome';end if;
 if (p_outcome='link_venue' and nullif(btrim(p_source_url),'') is null)
  or (nullif(btrim(p_source_url),'') is not null and btrim(p_source_url) !~ '^https?://[^[:space:]@/?#]+([/?#][^[:space:]@]*)?$') then
  raise exception 'Add a valid source supporting this decision';end if;
 select * into c from public.admin_review_cases where id=p_case_id and active for update;
 if not found or c.family is distinct from 'business_link' or c.item->>'entity_table' is distinct from 'organizations'
  or not coalesce(public.review_case_can_read(c.required_role),false)
  or not coalesce(public.review_case_sources_authorized(c.members),false) then
  raise exception 'Business case unavailable' using errcode='42501';end if;
 if c.fingerprint is distinct from p_fingerprint then raise exception 'Business evidence changed. Reload before saving.' using errcode='40001';end if;
 if (c.review_risk='safety' or c.item#>>'{risk_flags,requires_confirm}'='true'
  or c.item#>>'{risk_flags,confirm_may_be_required}'='true' or c.item#>>'{risk_flags,namesake}'='true') and not coalesce(p_confirm,false) then
  raise exception 'Confirm the business and venue evidence';end if;
 perform 1 from public.organizations where id=(c.item->>'entity_id')::uuid
  or (p_outcome='separate' and id=p_target_id) order by id for update;
 select * into source from public.organizations where id=(c.item->>'entity_id')::uuid;
 if not found or p_updated_at is null or source.updated_at is distinct from p_updated_at or source.duplicate_of_id is not null then
  raise exception 'Business changed. Reload before saving.' using errcode='40001';end if;
 perform 1 from public.venues where id=source.primary_venue_id or id in
  (select duplicate_of_id from public.venues where id=source.primary_venue_id) order by id for update;
 context:=api_private.admin_review_business_merge_context(source.id);
 if p_outcome='separate' then
  select * into target from public.organizations where id=p_target_id;
  if not found or target.id=source.id or target.duplicate_of_id is not null or p_target_updated_at is null
   or target.updated_at is distinct from p_target_updated_at then
   raise exception 'Surviving business changed. Reload before saving.' using errcode='40001';end if;
  if context#>>'{surviving_organization,id}' is distinct from target.id::text then
   raise exception 'Venue merge relationship changed. Reload before saving.' using errcode='40001';end if;
 else
  if context#>>'{surviving_organization,id}' is not null and context#>>'{surviving_organization,id}'<>source.id::text then
   raise exception 'Compare both business profiles before deciding' using errcode='40001';end if;
  if context#>>'{surviving_venue,id}' is not null then
   if p_target_id is null or context#>>'{surviving_venue,id}' is distinct from p_target_id::text then
    raise exception 'Venue relationship changed. Reload before saving.' using errcode='40001';end if;
   select * into venue from public.venues where id=p_target_id for update;
   if not found or p_target_updated_at is null or venue.updated_at is distinct from p_target_updated_at
    or venue.duplicate_of_id is not null then raise exception 'Venue changed. Reload before saving.' using errcode='40001';end if;
  elsif p_target_id is not null or p_target_updated_at is not null then
   raise exception 'Venue relationship changed. Reload before saving.' using errcode='40001';
  end if;
 end if;
 if p_outcome<>'link_venue' and (source.safety_gated is not false
  or (p_outcome='separate' and target.safety_gated is not false)
  or (venue.id is not null and venue.safety_gated is not false)) and not coalesce(p_confirm,false) then
  raise exception 'Confirm the protected business evidence; visibility stays unchanged';end if;
 if jsonb_array_length(c.members)<>1 then raise exception 'Review these business findings individually';end if;
 member:=c.members->0;
 select * into finding from public.entity_quality_findings where id=(member#>>'{meta,finding_id}')::bigint for update;
 if not found or member->>'queue_type' is distinct from 'business-quality' or finding.entity_type is distinct from 'organization'
  or finding.entity_id<>source.id or finding.dimension<>'linkage' or finding.reason_code<>'linkage_unresolved'
  or finding.state not in ('fail','pending') or finding.waived_at is not null
  or finding.evidence is distinct from member#>'{meta,evidence}' then
  raise exception 'Business finding changed. Reload before saving.' using errcode='40001';end if;
 if p_outcome='link_venue' then
  if venue.id is null or context->>'venue_merge_at' is null then raise exception 'Venue merge evidence unavailable';end if;
  if source.safety_gated is not false or source.status is distinct from 'active' or venue.safety_gated is not false then
   raise exception 'Review protected or inactive business and venue details before linking';end if;
  if not coalesce('venue'=any(source.roles),false) then raise exception 'Review the business role before linking a venue';end if;
  if venue.closed_at is not null or venue.status::text is distinct from 'approved' or venue.seo_indexable is not true
   or to_jsonb(venue)->>'claimed_by' is not null or source.claimed_by is not null
   or to_jsonb(venue)#>>'{field_provenance,manual_hold}'='true'
   or to_jsonb(venue)#>>'{field_provenance,organization_id,manual_hold}'='true'
   or to_jsonb(venue)#>>'{field_provenance,organization_id,human_reviewed}'='true'
   then raise exception 'Review protected, claimed or unpublished venue relationships first';end if;
  if venue.organization_id is not null and venue.organization_id<>source.id then
   raise exception 'Venue already belongs to another business. Reload the comparison.' using errcode='40001';end if;
  if exists(select 1 from public.organizations other where other.id<>source.id and other.primary_venue_id=venue.id
   and other.duplicate_of_id is null and other.status='active') then
   raise exception 'Venue already has another business profile. Review that relationship before linking';end if;
  if source.city_id is null or source.country_id is null then raise exception 'Add business city and country using Edit before linking';end if;
  if venue.city_id is null or venue.country_id is null then raise exception 'Add venue city and country in Venue details before linking';end if;
  if source.city_id is distinct from venue.city_id or source.country_id is distinct from venue.country_id then
   raise exception 'Venue has a different city or country. Keep the business separate or correct its location first';end if;
  perform 1 from public.venue_merge_audit a join public.venues d on d.id=a.drop_id
   where d.id=source.primary_venue_id and a.keep_id=venue.id and a.undone_at is null for share of a;
  if not found then raise exception 'Venue merge evidence unavailable' using errcode='40001';end if;
 end if;
 decision:=jsonb_build_object('outcome',p_outcome,'source_url',nullif(btrim(p_source_url),''),'actor_id',actor,
  'at',now(),'source_id',source.id,'target_id',target.id,'venue_id',venue.id,'human_reviewed',true,'ownership_verified',false);
 perform api_private.resolve_business_brand_quality_findings(array[finding.id],'waive',
  case when p_outcome='separate' then 'Business identity: ' else 'Business link: ' end||p_outcome||
  coalesce('. Source: '||nullif(btrim(p_source_url),''),'')||coalesce('. '||nullif(btrim(p_notes),''),''));
 if p_outcome='link_venue' then
  update public.venues set organization_id=source.id,updated_at=clock_timestamp() where id=venue.id;
  update public.organizations set primary_venue_id=venue.id,updated_at=clock_timestamp() where id=source.id;
  if not exists(select 1 from public.organizations where id=source.id and primary_venue_id=venue.id and duplicate_of_id is null)
   or not exists(select 1 from public.venues where id=venue.id and organization_id=source.id and duplicate_of_id is null)
   then raise exception 'Business link was not saved. Reload the evidence';end if;
 else
  if (select jsonb_build_array(o.primary_venue_id,o.claimed_by,o.safety_gated,o.duplicate_of_id,o.status,to_jsonb(o)->'seo_indexable',to_jsonb(o)->'visibility')
   from public.organizations o where o.id=source.id) is distinct from
   jsonb_build_array(source.primary_venue_id,source.claimed_by,source.safety_gated,source.duplicate_of_id,source.status,to_jsonb(source)->'seo_indexable',to_jsonb(source)->'visibility') then
   raise exception 'Keeping the profile changed its protection or relationships';end if;
  if target.id is not null and (select to_jsonb(o) from public.organizations o where o.id=target.id) is distinct from to_jsonb(target) then
   raise exception 'Keeping profiles changed the other business';end if;
  if venue.id is not null and (select to_jsonb(v) from public.venues v where v.id=venue.id) is distinct from to_jsonb(venue) then
   raise exception 'Keeping the profile changed the venue';end if;
 end if;
 update public.entity_quality_findings set evidence=coalesce(evidence,'{}')||jsonb_build_object('governance_resolution',decision) where id=finding.id;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('organization',source.id,case when p_outcome='separate' then 'human_business_identity_separate' else 'human_business_link_'||p_outcome end,
   jsonb_build_object('source',to_jsonb(source),'target',case when target.id is not null then to_jsonb(target) end,
    'venue',case when venue.id is not null then to_jsonb(venue) end,'finding',to_jsonb(finding)),decision||
   jsonb_build_object('source',(select to_jsonb(o) from public.organizations o where o.id=source.id),
    'target',case when target.id is not null then to_jsonb(target) end,
    'venue',case when venue.id is not null then (select to_jsonb(v) from public.venues v where v.id=venue.id) end));
 update public.admin_review_cases set active=false,updated_at=now() where id=c.id;
 insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
  values('review-case',c.id,actor,case when p_outcome='link_venue' then 'approve' else 'reject' end,nullif(btrim(p_notes),''));
 return jsonb_build_object('ok',true,'message','Business link review saved.');
end $fn$;
revoke all on function api_private.admin_review_business_link_choice(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean) from public,anon,authenticated;

do $dispatch$
declare definition text; anchor text:=E'begin\n if actor is null';
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position('api_private.admin_review_business_link_choice(' in definition)=0 then
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'Business decision entry point changed';end if;
  execute replace(definition,anchor,E'begin\n if p_outcome in (''link_venue'',''independent'',''separate'') then\n  return api_private.admin_review_business_link_choice(p_case_id,p_fingerprint,p_updated_at,p_target_id,p_target_updated_at,p_outcome,p_source_url,p_notes,p_confirm);\n end if;\n if actor is null');
 end if;
end $dispatch$;

