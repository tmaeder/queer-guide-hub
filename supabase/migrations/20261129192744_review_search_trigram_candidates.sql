SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE FUNCTION api_private.review_member_search_text(p_members jsonb)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=''
AS $search$
 SELECT coalesce(string_agg(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),E'\n'),'')
 FROM pg_catalog.jsonb_array_elements(p_members) m
$search$;
REVOKE ALL ON FUNCTION api_private.review_member_search_text(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION api_private.review_member_search_text(jsonb) TO service_role;
CREATE INDEX admin_review_cases_active_search_trgm ON public.admin_review_cases
USING gin (api_private.review_member_search_text(members) extensions.gin_trgm_ops) WHERE active;
