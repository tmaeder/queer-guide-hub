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
 definition:=pg_get_functiondef('public._city_quality_full_profile()'::regprocedure);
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

 definition:=pg_get_functiondef('api_private.admin_review_city_context(uuid)'::regprocedure);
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
