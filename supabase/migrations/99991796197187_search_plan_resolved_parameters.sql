-- Resolve query/city intent before planning the candidate query. Inlining these
-- bound values removes unreachable browse branches and repeated query parsing.
do $migration$
declare
  function_oid oid := 'api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure;
  definition text := pg_get_functiondef(function_oid);
  prefix_start integer := position('with toks as (' in definition);
  prefix_end integer := position('vnn as (' in definition);
  prefix text;
  original_using text := 'using p_query, p_query_vec, p_content_types, p_filters, p_lat, p_lng, p_radius_km, p_now, p_limit, p_offset, p_date_from, p_date_to, p_price_min, p_price_max, p_sort;';
  resolved_prefix text := $prefix$with p2 as not materialized (select $16::text q0, $17::text dcity, $18::geography origin, $19::text boost_city, $20::text eff_q, $21::tsquery eff_tsquery, $22::text exact_query),
$prefix$;
  parameter_execution text;
begin
  if position(resolved_prefix in definition) > 0 then return; end if;
  if prefix_start = 0 or prefix_end <= prefix_start
    or position('declare result jsonb;' in definition) = 0
    or position(original_using in definition) = 0
    or position(E'begin\nexecute $q$' in definition) = 0 then
    raise exception 'Expected unresolved query parameters in search_hybrid';
  end if;
  prefix := substring(definition from prefix_start for prefix_end-prefix_start);
  parameter_execution := 'execute $parameters$' || rtrim(prefix, E' ,\n') || $parse$
select p2.*, websearch_to_tsquery('simple',unaccent(eff_q)) as eff_tsquery,
  lower(unaccent(coalesce(eff_q,q0))) as exact_query from p2
$parameters$ into parsed_query using p_query, p_query_vec, p_content_types, p_filters, p_lat, p_lng, p_radius_km;
$parse$;
  definition := replace(definition, prefix, resolved_prefix);
  definition := replace(definition, 'declare result jsonb;', 'declare result jsonb; parsed_query record;');
  definition := replace(definition, E'begin\nexecute $q$', E'begin\n' || parameter_execution || 'execute $q$');
  definition := replace(definition, original_using,
    rtrim(original_using, ';') || ', parsed_query.q0, parsed_query.dcity, parsed_query.origin, parsed_query.boost_city, parsed_query.eff_q, parsed_query.eff_tsquery, parsed_query.exact_query;');
  definition := replace(definition, 'websearch_to_tsquery(''simple'',unaccent(p.eff_q))', 'p.eff_tsquery');
  definition := replace(definition, 'lower(unaccent(coalesce(p.eff_q,p.q0)))', 'p.exact_query');
  execute definition;
end
$migration$;
