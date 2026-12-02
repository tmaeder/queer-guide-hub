-- Reuse FTS document rows instead of fetching each match again by primary key.
do $migration$
declare
  function_oid oid := 'api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;
  definition text := pg_get_functiondef(function_oid);
  projection text := 'sd.doc_id, sd.entity_id, sd.entity_type, sd.city, sd.is_featured, sd.quality_score, sd.lgbtq_score, sd.liveness_status, sd.closed_at, sd.start_date, sd.end_date, sd.price_min, sd.price_max, sd.trust_score, sd.search_tsv, sd.title, sd.facets, sd.geog, sd.country, sd.safety_gated, sd.is_free';
  old_fts text := 'ftsonly as materialized (select sd.doc_id from public.search_documents sd, p2 p';
  new_fts text := 'ftsonly as materialized (select '||projection||' from public.search_documents sd, p2 p';
  old_base text := 'base as (select sd.* from public.search_documents sd where (select eff_q from p2) is not null and sd.doc_id in (select doc_id from kwvec)';
  new_base text := $new$base as (select sd.* from ftsonly sd
  union all
  select $new$||projection||$new$ from public.search_documents sd where (select eff_q from p2) is not null and sd.doc_id in (select doc_id from kwvec except select doc_id from ftsonly)$new$;
begin
  if position(new_fts in definition) > 0 and position(new_base in definition) > 0 then return; end if;
  if (length(definition) - length(replace(definition, old_fts, ''))) / length(old_fts) <> 1
    or (length(definition) - length(replace(definition, old_base, ''))) / length(old_base) <> 1 then
    raise exception 'Expected original keyword document branches in search_hybrid';
  end if;
  definition := replace(replace(definition, old_fts, new_fts), old_base, new_base);
  -- Keep large display fields out of the materialized candidate rows.
  execute replace(definition, 'select sd.* from public.search_documents sd', 'select '||projection||' from public.search_documents sd');
end
$migration$;
