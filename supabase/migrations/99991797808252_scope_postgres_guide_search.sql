-- Guide searches only need fuzzy titles from the small guide scope.
-- Preserve the global FTS threshold, and retain the original keyword gate
-- for vector hits without collecting out-of-scope fuzzy matches.
do $migration$
declare
  hybrid_oid oid := 'api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;
  facets_oid oid := 'api_private.search_facets(text,text[],jsonb,double precision,double precision,double precision,timestamptz,extensions.vector)'::regprocedure;
  hybrid_definition text := pg_get_functiondef(hybrid_oid);
  facets_definition text := pg_get_functiondef(facets_oid);
  old_hybrid text := $sql$kwonly as materialized (select doc_id from ftsonly union select sd.doc_id from public.search_documents sd, p2 p where p.eff_q is not null and (select count(*) from (select 1 from ftsonly limit 20) z) < 20 and sd.title % p.eff_q and (not (select narrow from kwdf) or lower(sd.city)=lower(p.dcity))),
kwvec as materialized (select doc_id from kwonly union select doc_id from vnn where exists (select 1 from kwonly)),$sql$;
  new_hybrid text := $sql$guide_titles as materialized (
  select doc_id, title, city
  from public.search_documents
  where $3 = array['guide']::text[] and entity_type = 'guide'
),
kwonly as materialized (
  select doc_id from ftsonly
  union
  select sd.doc_id from public.search_documents sd, p2 p
  where $3 is distinct from array['guide']::text[]
    and p.eff_q is not null and (select count(*) from (select 1 from ftsonly limit 20) z) < 20
    and sd.title % p.eff_q and (not (select narrow from kwdf) or lower(sd.city)=lower(p.dcity))
  union
  select sd.doc_id from guide_titles sd, p2 p
  where p.eff_q is not null and (select count(*) from (select 1 from ftsonly limit 20) z) < 20
    and sd.title % p.eff_q and (not (select narrow from kwdf) or lower(sd.city)=lower(p.dcity))
),
kwvec as materialized (
  select doc_id from kwonly
  union
  select doc_id from vnn
  where exists (select 1 from kwonly)
    or case when $3 = array['guide']::text[] and exists (
      select 1 from vnn join guide_titles using (doc_id)
    ) then exists (
      select 1 from public.search_documents sd, p2 p
      where p.eff_q is not null and sd.title % p.eff_q
        and (not (select narrow from kwdf) or lower(sd.city)=lower(p.dcity))
    ) else false end
),$sql$;
  old_facets text := $sql$match as (
  select doc_id from fts
  union
  select sd.doc_id from public.search_documents sd, params p
  where p.q is not null and (select count(*) from (select 1 from fts limit 20) z) < 20 and sd.title % p.q
  union
  select doc_id from vnn
),$sql$;
  new_facets text := $sql$guide_titles as materialized (
  select doc_id, title
  from public.search_documents
  where p_content_types = array['guide']::text[] and entity_type = 'guide'
),
match as (
  select doc_id from fts
  union
  select sd.doc_id from public.search_documents sd, params p
  where p_content_types is distinct from array['guide']::text[]
    and p.q is not null and (select count(*) from (select 1 from fts limit 20) z) < 20 and sd.title % p.q
  union
  select sd.doc_id from guide_titles sd, params p
  where p.q is not null and (select count(*) from (select 1 from fts limit 20) z) < 20 and sd.title % p.q
  union
  select doc_id from vnn
),$sql$;
begin
  if position(new_hybrid in hybrid_definition) > 0 and position(new_facets in facets_definition) > 0 then
    return;
  end if;

  if cardinality(string_to_array(hybrid_definition, old_hybrid)) <> 2
    or cardinality(string_to_array(facets_definition, old_facets)) <> 2 then
    raise exception 'Expected the current fuzzy candidate CTEs in Postgres search';
  end if;

  execute replace(hybrid_definition, old_hybrid, new_hybrid);
  execute replace(facets_definition, old_facets, new_facets);
end
$migration$;
