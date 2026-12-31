-- Native snapshot regression, invoked only by the existing local E2E DB guard.
-- All IDs are fresh synthetic rows; the transaction always rolls back.
begin;
set local statement_timeout = '20s';

do $fixture$
declare
  marker text := 'qgdir' || replace(gen_random_uuid()::text,'-','');
  supported uuid := gen_random_uuid();
  legacy uuid := gen_random_uuid();
  unchecked uuid := gen_random_uuid();
  review uuid := gen_random_uuid();
  unsupported uuid := gen_random_uuid();
  org_supported uuid := gen_random_uuid();
  org_hidden uuid := gen_random_uuid();
  page jsonb;
  facets jsonb;
  suggestions jsonb;
  found_count integer;
begin
  perform set_config('test.directory_search_marker', marker, true);
  -- Model stale search documents without modifying any source venue, org or event.
  insert into public.search_documents(doc_id,entity_type,entity_id,title,slug,search_tsv,facets,city,
    country,liveness_status,quality_score)
  select kind||':'||entity::text,kind,entity,marker||' '||label,marker||'-'||label,
    to_tsvector('simple',marker||' '||label),
    jsonb_build_object('category',category,'tags',jsonb_build_array(marker)),marker,'ZZ','live',quality
  from (values
    ('venue',supported,'supported','bar',10::smallint),
    ('venue',legacy,'legacy','cruising',20::smallint),
    ('venue',unchecked,'unchecked','held',100::smallint),
    ('venue',review,'review','held',100::smallint),
    ('venue',unsupported,'unsupported','held',100::smallint),
    ('organization',org_supported,'orgsupported','support',10::smallint),
    ('organization',org_hidden,'orghidden','held',100::smallint),
    ('event',unsupported,'publicevent','event',10::smallint)
  ) as input(kind,entity,label,category,quality);

  insert into api_private.directory_decisions(kind,entity_id,verdict) values
    ('venue',supported,'supported'),('venue',unchecked,'unchecked'),
    ('venue',review,'review'),('venue',unsupported,'unsupported'),
    ('organization',org_supported,'supported'),('organization',org_hidden,'review');

  if (select count(*) from api_private.directory_search_documents where city=marker) <> 4
    then raise exception 'directory projection disagrees with exact verdict rule'; end if;
  if exists(select 1 from public.search_documents s where s.city=marker
    and (s.entity_type not in ('venue','organization') or api_private.directory_visible(s.entity_type,s.entity_id))
        is distinct from exists(select 1 from api_private.directory_search_documents d where d.doc_id=s.doc_id))
    then raise exception 'directory projection drifted from canonical visibility'; end if;
  if has_table_privilege('anon','api_private.directory_search_documents','select')
    or has_table_privilege('authenticated','api_private.directory_search_documents','select')
    or has_table_privilege('service_role','api_private.directory_search_documents','select')
    then raise exception 'private query projection became externally readable'; end if;

  page:=api_private.search_hybrid(p_content_types=>array['venue','organization','event'],
    p_filters=>jsonb_build_object('city',marker),p_limit=>1);
  if (page->>'total')::int<>4 or jsonb_array_length(page->'hits')<>1
    then raise exception 'hidden directory entries influenced total/page cap'; end if;
  page:=api_private.search_hybrid(p_content_types=>array['venue','organization','event'],
    p_filters=>jsonb_build_object('city',marker),p_limit=>10,p_offset=>1);
  if (page->>'total')::int<>4 or jsonb_array_length(page->'hits')<>3
    then raise exception 'directory pagination was filtered after offset'; end if;

  facets:=api_private.search_facets(p_content_types=>array['venue','organization','event'],
    p_filters=>jsonb_build_object('city',marker));
  if facets->'type' is distinct from '{"venue":2,"organization":1,"event":1}'::jsonb
    or facets->'category' ? 'held' or facets->'category_options' ? 'held'
    or facets->'category'->>'cruising' is distinct from '1'
    then raise exception 'directory decisions changed facet counts or unrelated category semantics'; end if;

  suggestions:=api_private.search_autocomplete(marker,array['venue'],6);
  if jsonb_array_length(suggestions)<>2 or exists(
    select 1 from jsonb_array_elements(suggestions) hit where hit->>'objectID' not in (supported::text,legacy::text))
    then raise exception 'directory autocomplete exposed a stale candidate'; end if;

  -- Event location is deliberately not a directory listing. Keep the existing
  -- exact name/address-only fallback and its private/gated constraints intact.
  if position('jsonb_build_object(''name'',v.name,''address'',v.address)' in
       pg_get_functiondef('api_private.event_place(uuid)'::regprocedure))=0
    or position('not e.gated_location_private' in pg_get_functiondef('api_private.event_place(uuid)'::regprocedure))=0
    or position('not v.gated_location_private' in pg_get_functiondef('api_private.event_place(uuid)'::regprocedure))=0
    or position('not api_private.directory_visible' in pg_get_functiondef('api_private.event_place(uuid)'::regprocedure))=0
    then raise exception 'existing event-only location fallback contract changed'; end if;

  if api_private.get_entity_detail('venue',unsupported) is not null
    or api_private.get_entity_detail('organization',org_hidden) is not null
    or api_private.get_entity_detail('event',unsupported)->>'objectID' is distinct from unsupported::text
    then raise exception 'hidden source lookup or separate public event identity was mishandled'; end if;

  -- One real visibility transition through the normal derived queue; same
  -- verdict/evidence mutations do not create work, and transition back reuses it.
  update api_private.directory_decisions set verdict='review' where kind='venue' and entity_id=supported;
  update api_private.directory_decisions set evidence='{"basis":"synthetic"}',verdict='unsupported'
    where kind='venue' and entity_id=supported;
  update api_private.directory_decisions set verdict='supported' where kind='venue' and entity_id=supported;
  select count(*) into found_count from public.search_reindex_queue where entity_type='venue' and entity_id=supported;
  if found_count<>1 or api_private.get_entity_detail('venue',supported) is null
    then raise exception 'decision transition did not preserve exact deduplicated index work'; end if;
end $fixture$;

set local role anon;
do $anon$
begin
  if (select count(*) from public.search_documents where city=current_setting('test.directory_search_marker'))<>4
    then raise exception 'anonymous direct search document policy leaked hidden rows'; end if;
end $anon$;
reset role;

set local role authenticated;
do $member$
begin
  if (select count(*) from public.search_documents where city=current_setting('test.directory_search_marker'))<>4
    then raise exception 'authenticated direct search document policy leaked hidden rows'; end if;
end $member$;
reset role;

rollback;
select 'directory search native snapshot regression passed';
