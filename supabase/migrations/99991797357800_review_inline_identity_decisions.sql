-- 99991797357800_review_hidden_region_identity
--
-- TODO: why this migration exists.

-- A reviewed region can retain its relationships without posing as a verified settlement.
set local lock_timeout='5s';

create or replace function api_private.review_hidden_reference_city(p_id uuid)
returns boolean language sql stable security definer set search_path=''
as $fn$
 select exists(select 1 from public.cities c where c.id=p_id and c.duplicate_of_id is null
  and c.seo_indexable is false and c.shell_status not in ('ghost','merged')
  and c.field_provenance#>>'{city_place_audit,status}'='reference_only'
  and c.field_provenance#>>'{city_place_audit,fingerprint}'=public.geo_cms_fingerprint(c.id));
$fn$;
revoke all on function api_private.review_hidden_reference_city(uuid) from public,anon,authenticated;

do $patch$
declare definition text; needle text; replacement text; view_definition text;
begin
 -- Both the public profile and its full-scan counterpart must use the same lifecycle rule.
 needle:=$old$WHEN (c.slug ~~ 'tmp-%'::text OR c.shell_status = 'placeholder'::text)$old$;
 replacement:=$new$WHEN c.seo_indexable IS FALSE
                     AND c.shell_status <> ALL (ARRAY['ghost'::text, 'merged'::text])
                     AND c.field_provenance #>> '{city_place_audit,status}' = 'reference_only'
                     AND c.field_provenance #>> '{city_place_audit,fingerprint}' = public.geo_cms_fingerprint(c.id)
                     THEN 'internal_record'::text
                    $new$||needle;
 view_definition:=pg_get_viewdef('public.city_quality_profile'::regclass,true);
 if position('reference_only' in view_definition)=0 then
  if (length(view_definition)-length(replace(view_definition,needle,'')))/length(needle)<>1 then
   raise exception 'City lifecycle view contract changed'; end if;
  execute 'create or replace view public.city_quality_profile as '||replace(view_definition,needle,replacement);
 end if;
 definition:=regexp_replace(pg_get_functiondef('public._city_quality_full_profile()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position('reference_only' in definition)=0 then
  if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
   raise exception 'City lifecycle function contract changed'; end if;
  execute replace(definition,needle,replacement);
 end if;

 definition:=regexp_replace(pg_get_functiondef('api_private.review_geography_applicability()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 needle:=$old$if exists(select 1 from public.geo_places where id=new.place_id and place_type='city')$old$;
 if position('hidden_reference_city' in definition)=0 then
  if position(needle in definition)=0 then raise exception 'Geography applicability contract changed'; end if;
  replacement:=$new$if api_private.review_hidden_reference_city(new.place_id)
   and new.checks->>'country_match'='true' then
  new.status:='not_applicable';
  new.checks:=coalesce(new.checks,'{}')||jsonb_build_object('identity_verified',false,
   'applicability','hidden_reference_city','reason','Reviewed non-settlement reference: hidden, links preserved; settlement identity is not verified.');
 els$new$||needle;
  execute replace(definition,needle,replacement);
 end if;

 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_city_context(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position($field$'slug',c.slug$field$ in definition)=0 then
  needle:=$field$'id',c.id,'name',c.name$field$;
  if position(needle in definition)=0 then raise exception 'City context identity contract changed'; end if;
  execute replace(definition,needle,$field$'slug',c.slug,$field$||needle);
 end if;

 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_city_identity(uuid,text,timestamptz,text,jsonb,uuid,timestamptz,text,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position('human_non_settlement_reference' in definition)=0 then
  needle:=$old$p_outcome not in ('correct','confirm','merge','archive')$old$;
  if position(needle in definition)=0 then raise exception 'Place outcomes changed'; end if;
  definition:=replace(definition,needle,$new$p_outcome not in ('correct','confirm','merge','archive','reference')$new$);
  definition:=replace(definition,$old$p_outcome in ('merge','archive')$old$,$new$p_outcome in ('merge','archive','reference')$new$);
  needle:=$old$'wikidata_qid',city.wikidata_qid,'shell_status',city.shell_status);$old$;
  if position(needle in definition)=0 then raise exception 'Place audit contract changed'; end if;
  definition:=replace(definition,needle,$new$'wikidata_qid',city.wikidata_qid,'shell_status',city.shell_status,
   'seo_indexable',city.seo_indexable,'classification',city.field_provenance->'city_place_audit');$new$);
  needle:=$old$'wikidata_qid',wikidata_qid,'shell_status',shell_status,'actor_id',actor)$old$;
  if position(needle in definition)=0 then raise exception 'Place outcome audit changed'; end if;
  definition:=replace(definition,needle,$new$'wikidata_qid',wikidata_qid,'shell_status',shell_status,'actor_id',actor,
   'seo_indexable',seo_indexable,'classification',field_provenance->'city_place_audit')$new$);
  needle:=$old$elsif p_outcome='merge' then$old$;
  if position(needle in definition)=0 then raise exception 'Place merge branch changed'; end if;
  replacement:=$new$elsif p_outcome='reference' then
  if city.seo_indexable is distinct from false or city.duplicate_of_id is not null
   or city.shell_status in ('ghost','merged')
   or not (city.slug like 'tmp-%' or city.shell_status='placeholder') then
   raise exception 'Only unpublished placeholders can be kept as hidden references'; end if;
  verification:=public.geo_cms_verify(city.id);
  context:=api_private.admin_review_city_context(city.id);
  if context#>>'{geography,checks,country_match}' is distinct from 'true' then
   raise exception 'Correct the country before retaining a hidden reference'; end if;
  update public.cities set updated_at=now(),field_provenance=coalesce(city.field_provenance,'{}')||
   jsonb_build_object('city_place_audit',coalesce(city.field_provenance->'city_place_audit','{}')||
    jsonb_build_object('status','reference_only','reason','human_non_settlement_reference',
     'fingerprint',public.geo_cms_fingerprint(city.id),
     'actor_id',actor,'case_id',c.id,'at',now(),'note',nullif(btrim(p_notes),''))) where id=city.id;
  closed:=true;
 $new$||needle;
  definition:=replace(definition,needle,replacement);
  needle:=$old$if target.updated_at is distinct from p_target_updated_at then$old$;
  if position(needle in definition)=0 then raise exception 'Place target version guard changed'; end if;
  definition:=replace(definition,needle,$new$if api_private.review_hidden_reference_city(target.id) then
   raise exception 'A hidden non-settlement reference cannot receive a city merge'; end if;
  $new$||needle);
  definition:=replace(definition,$old$case when p_outcome='archive' then 'reject' else 'approve' end$old$,
   $new$case when p_outcome in ('archive','reference') then 'reject' else 'approve' end$new$);
  execute definition;
 end if;
end $patch$;

do $context$
declare definition text; needle text;
begin
 definition:=regexp_replace(pg_get_functiondef('api_private.admin_review_business_merge_context(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position($field$'updated_at',o.updated_at$field$ in definition)=0 then
  needle:=$field$'organization',jsonb_build_object('name',o.name$field$;
  if position(needle in definition)=0 then raise exception 'Business source context changed'; end if;
  definition:=replace(definition,needle,$field$'organization',jsonb_build_object('id',o.id,'updated_at',o.updated_at,'name',o.name$field$);
  needle:=$field$'id',ko.id,'name',ko.name$field$;
  if position(needle in definition)=0 then raise exception 'Business target context changed'; end if;
  definition:=replace(definition,needle,$field$'id',ko.id,'updated_at',ko.updated_at,'name',ko.name$field$);
  needle:=$field$'venue_merge_at',a.created_at,$field$;
  if position(needle in definition)=0 then raise exception 'Business merge evidence changed'; end if;
  execute replace(definition,needle,$field$'field_transfer',case when not o.safety_gated and not ko.safety_gated
   then public.merge_gap_patch('organization',to_jsonb(ko),to_jsonb(o)) end,$field$||needle);
 end if;
end $context$;

create or replace function api_private.admin_review_business_identity(
 p_case_id uuid,p_fingerprint text,p_updated_at timestamptz,p_target_id uuid,p_target_updated_at timestamptz,
 p_outcome text,p_source_url text,p_notes text default null,p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare c public.admin_review_cases; source public.organizations; target public.organizations;
 finding public.entity_quality_findings; member jsonb; context jsonb; result jsonb; decision jsonb; actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(public.has_any_role_jwt(array['admin'::public.app_role]),false) then
  raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_outcome is null or p_outcome not in ('merge','separate') then raise exception 'Choose a business outcome'; end if;
 if nullif(btrim(p_source_url),'') is null or btrim(p_source_url) !~ '^https?://[^[:space:]@]+$' then
  raise exception 'Add a valid source supporting this decision'; end if;
 select * into c from public.admin_review_cases where id=p_case_id and active for update;
 if not found or c.family is distinct from 'business_link' or c.item->>'entity_table' is distinct from 'organizations'
  or not coalesce(public.review_case_can_read(c.required_role),false)
  or not coalesce(public.review_case_sources_authorized(c.members),false) then
  raise exception 'Business case unavailable' using errcode='42501'; end if;
 if c.fingerprint is distinct from p_fingerprint then raise exception 'Business evidence changed. Reload before saving.' using errcode='40001'; end if;
 if (p_outcome='merge' or c.review_risk='safety' or c.item#>>'{risk_flags,requires_confirm}'='true'
  or c.item#>>'{risk_flags,confirm_may_be_required}'='true') and not coalesce(p_confirm,false) then
  raise exception 'Confirm the business evidence and transferred details'; end if;
 perform 1 from public.organizations where id in ((c.item->>'entity_id')::uuid,p_target_id) order by id for update;
 select * into source from public.organizations where id=(c.item->>'entity_id')::uuid;
 if not found or p_updated_at is null or source.updated_at is distinct from p_updated_at or source.duplicate_of_id is not null then
  raise exception 'Business changed. Reload before saving.' using errcode='40001'; end if;
 select * into target from public.organizations where id=p_target_id;
 if not found or p_target_updated_at is null or target.updated_at is distinct from p_target_updated_at or target.duplicate_of_id is not null or target.id=source.id then
  raise exception 'Surviving business changed. Reload before saving.' using errcode='40001'; end if;
 if source.safety_gated is not false or target.safety_gated is not false then
  raise exception 'Protected business details must be reviewed before deciding'; end if;
 if source.status is distinct from 'active' or target.status is distinct from 'active' then
  raise exception 'Review inactive business status before deciding'; end if;
 perform 1 from public.venues where id=source.primary_venue_id or id in
  (select duplicate_of_id from public.venues where id=source.primary_venue_id) order by id for update;
 context:=api_private.admin_review_business_merge_context(source.id);
 if context#>>'{surviving_organization,id}' is distinct from target.id::text or context->>'venue_merge_at' is null then
  raise exception 'Venue merge relationship changed. Reload before saving.' using errcode='40001'; end if;
 perform 1 from public.venue_merge_audit a join public.venues d on d.id=a.drop_id
  where d.id=source.primary_venue_id and a.keep_id=d.duplicate_of_id and a.undone_at is null for share of a;
 if not found then raise exception 'Venue merge evidence unavailable' using errcode='40001'; end if;
 if jsonb_array_length(c.members)<>1 then raise exception 'Review these business findings individually'; end if;
 member:=c.members->0;
 select * into finding from public.entity_quality_findings where id=(member#>>'{meta,finding_id}')::bigint for update;
 if not found or member->>'queue_type' is distinct from 'business-quality' or finding.entity_type is distinct from 'organization'
  or finding.entity_id<>source.id or finding.dimension<>'linkage' or finding.reason_code<>'linkage_unresolved'
  or finding.state not in ('fail','pending') or finding.waived_at is not null
  or finding.evidence is distinct from member#>'{meta,evidence}' then
  raise exception 'Business finding changed. Reload before saving.' using errcode='40001'; end if;
 if p_outcome='merge' then
  if source.claimed_by is not null or source.country_id is distinct from target.country_id
   or source.city_id is distinct from target.city_id then raise exception 'Reconcile claims and location differences before merging'; end if;
  if exists(select 1 from public.venues v where v.organization_id=source.id
     and (v.duplicate_of_id is null or v.duplicate_of_id is distinct from
      (select duplicate_of_id from public.venues where id=source.primary_venue_id)))
   or exists(select 1 from public.hotels where organization_id=source.id)
   or exists(select 1 from public.marketplace_brands where organization_id=source.id)
   or exists(select 1 from public.marketplace_merchants where organization_id=source.id)
   or exists(select 1 from public.affiliate_partners where organization_id=source.id)
   or exists(select 1 from public.news_sources where organization_id=source.id) then
   raise exception 'Related venues, hotels or commerce records need reconciliation before merging'; end if;
  result:=public.merge_entities(p_type=>'organization',p_keep_id=>target.id,p_drop_id=>source.id);
  if result->>'audit_id' is null or result->>'error' is not null then raise exception 'Business merge was refused'; end if;
 end if;
 decision:=jsonb_build_object('outcome',p_outcome,'source_url',btrim(p_source_url),'actor_id',actor,
  'at',now(),'source_id',source.id,'target_id',target.id,'human_reviewed',true,'merge_result',result);
 perform api_private.resolve_business_brand_quality_findings(array[finding.id],'waive',
  'Business identity: '||p_outcome||'. Source: '||btrim(p_source_url)||coalesce('. '||nullif(btrim(p_notes),''),''));
 update public.entity_quality_findings set evidence=coalesce(evidence,'{}')||jsonb_build_object('governance_resolution',decision) where id=finding.id;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('organization',source.id,'human_business_identity_'||p_outcome,
   jsonb_build_object('source',to_jsonb(source),'target',to_jsonb(target),'finding',to_jsonb(finding)),decision);
 update public.admin_review_cases set active=false,updated_at=now() where id=c.id;
 insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
  values('review-case',c.id,actor,case when p_outcome='merge' then 'approve' else 'reject' end,nullif(btrim(p_notes),''));
 return jsonb_build_object('ok',true,'message','Business review saved.');
end $fn$;
revoke all on function api_private.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean) from public,anon,authenticated;

create or replace function public.admin_review_business_identity(
 p_case_id uuid,p_fingerprint text,p_updated_at timestamptz,p_target_id uuid,p_target_updated_at timestamptz,
 p_outcome text,p_source_url text,p_notes text default null,p_confirm boolean default false)
returns jsonb language sql security definer set search_path=''
as $fn$select api_private.admin_review_business_identity(p_case_id,p_fingerprint,p_updated_at,p_target_id,p_target_updated_at,p_outcome,p_source_url,p_notes,p_confirm)$fn$;
revoke all on function public.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean) from public,anon;
grant execute on function public.admin_review_business_identity(uuid,text,timestamptz,uuid,timestamptz,text,text,text,boolean) to authenticated;
