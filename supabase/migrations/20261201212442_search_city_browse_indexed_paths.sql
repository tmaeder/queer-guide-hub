-- Preserve search results while making city-only browse predicates indexable.
set lock_timeout = '3s';
set statement_timeout = '60s';

create index if not exists search_documents_lower_city_idx
  on public.search_documents (lower(city));

do $migration$
declare
  function_oid oid := 'api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamp with time zone,integer,integer,timestamp with time zone,timestamp with time zone,numeric,numeric,text)'::regprocedure;
  definition text := pg_get_functiondef(function_oid);
  original_branch text := $old$select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and ((p.boost_city is null) or (p.boost_city is not null and lower(sd.city)=p.boost_city) or (p.dcity is not null and sd.city is null and sd.search_tsv @@ websearch_to_tsquery('simple',unaccent(p.q0))))$old$;
  indexed_branches text := $new$select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is null
  union all
  select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is not null and lower(sd.city)=p.boost_city
  union all
  select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is not null and p.dcity is not null and sd.city is null and sd.search_tsv @@ websearch_to_tsquery('simple',unaccent(p.q0))$new$;
begin
  if position(indexed_branches in definition) > 0 then
    return;
  end if;
  if (length(definition) - length(replace(definition, original_branch, ''))) / length(original_branch) <> 1 then
    raise exception 'Expected exactly one city browse branch in search_hybrid';
  end if;
  execute replace(definition, original_branch, indexed_branches);
end
$migration$;
