-- Exercise repeated lookups with a cached plan. All fixture rows roll back.
begin;
set local plan_cache_mode=force_generic_plan;
do $test$
declare
  target uuid := gen_random_uuid();
  city uuid := gen_random_uuid();
  base jsonb := jsonb_build_object(
    'id',target,'city_id',city,'country_id',gen_random_uuid(),
    'name','Cobalt Terrace','category','bar','address','12 Cobalt Street',
    'data_source','identity-fixture','external_id',gen_random_uuid());
  draft jsonb := base || jsonb_build_object('id',gen_random_uuid(),'external_id',null);
begin
  perform api_private.cache_content_identity('venue',base);
  -- Supply the category normally read from the linked venue for this synthetic ID.
  update api_private.content_identity_cache set document=document||'{"category":"bar"}'
    where entity_type='venue' and entity_id=target;
  if api_private.resolve_content_identity('venue',draft||'{"name":"Cobolt Terrace"}') is distinct from target then
    raise exception 'One-edit premises match lost';
  end if;
  if api_private.resolve_content_identity('venue',draft||'{"name":"Completely Different"}') is not null then
    raise exception 'House number alone matched';
  end if;
  if api_private.resolve_content_identity('venue',draft||'{"name":"Cobalt Terrace 2"}') is not null then
    raise exception 'Numbered branch matched';
  end if;
  if api_private.resolve_content_identity('venue',base||jsonb_build_object(
    'id',gen_random_uuid(),'name','Renamed Place','city_id',gen_random_uuid())) is distinct from target then
    raise exception 'Source identity lost';
  end if;

  base:=base||'{"address":null,"phone_e164":"+12025550101"}';
  perform api_private.cache_content_identity('venue',base);
  update api_private.content_identity_cache set document=document||'{"category":"bar"}'
    where entity_type='venue' and entity_id=target;
  draft:=base||jsonb_build_object('id',gen_random_uuid(),'external_id',null,'name','Cobalt Terrac');
  if api_private.resolve_content_identity('venue',draft) is distinct from target then
    raise exception 'One-edit phone match lost';
  end if;
  if api_private.resolve_content_identity('venue',draft||'{"phone_e164":"+12025550102"}') is not null then
    raise exception 'Contradictory phone matched';
  end if;
end
$test$;
select 'venue candidate regression passed' result;
rollback;
