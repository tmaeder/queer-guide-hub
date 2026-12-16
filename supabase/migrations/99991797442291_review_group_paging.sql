-- Search grouped proposals once and hydrate the selected page in one scan.
begin;
set local lock_timeout='5s';

-- Bind names at creation so the pure policy can inline into worklist scans.
create or replace function api_private.review_job_needs_input(p_status text,p_attempts integer,p_outcome jsonb)
returns boolean language sql immutable
return coalesce(p_status='blocked' and (
 p_outcome->>'reason'=any(array[
  'source_not_authorized','missing_action_candidate','missing_source_url','missing_source',
  'conflicting_identity','protected_review','mandatory_human_publication_review',
  'private_consent_or_moderation','visual_evidence_requires_human_review',
  'city_lifecycle_requires_human_review']) or p_attempts>=3),false);

create or replace function api_private.review_proposal_group_title(p_spec jsonb,p_fallback text)
returns text language plpgsql stable set search_path='' as $fn$
declare v_title text;v_target_id uuid;
begin
 if p_spec is null then return p_fallback;end if;
 v_target_id:=(p_spec->>'entity_id')::uuid;
 -- Read only the display column; whole-row JSON also loads unrelated content.
 case p_spec->>'table'
  when 'events' then select t.title into v_title from public.events t where t.id=v_target_id;
  when 'venues' then select t.name into v_title from public.venues t where t.id=v_target_id;
  when 'organizations' then select t.name into v_title from public.organizations t where t.id=v_target_id and (t.status='active' or coalesce(api_private.is_admin(auth.uid()),false));
  when 'cities' then select t.name into v_title from public.cities t where t.id=v_target_id;
  when 'countries' then select t.name into v_title from public.countries t where t.id=v_target_id;
  when 'personalities' then select t.name into v_title from public.personalities t where t.id=v_target_id;
  when 'hotels' then select t.name into v_title from public.hotels t where t.id=v_target_id;
  when 'queer_villages' then select t.name into v_title from public.queer_villages t where t.id=v_target_id;
  when 'news_articles' then select t.title into v_title from public.news_articles t where t.id=v_target_id;
  when 'marketplace_listings' then select t.title into v_title from public.marketplace_listings t where t.id=v_target_id;
  when 'unified_tags' then select t.name into v_title from public.unified_tags t where t.id=v_target_id;
  else
   execute format('select coalesce(to_jsonb(t)->>''title'',to_jsonb(t)->>''name'') from public.%I t where id=$1',p_spec->>'table')
    into v_title using v_target_id;
 end case;
 return coalesce(v_title,p_fallback);
end $fn$;

do $patch$
declare d text;search_start integer;search_end integer;filter_start integer;filter_end integer;
 hydrate_start integer;hydrate_end integer;
begin
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 search_start:=position('search_candidates AS MATERIALIZED (' in d);
 search_end:=position(', authorized AS MATERIALIZED (' in d);
 if search_start=0 or search_end<=search_start or position('WITH grouped_snapshot AS MATERIALIZED (' in d)=0
 then raise exception 'Grouped search contract changed';end if;
 -- The grouped snapshot has no search index. Exact member/title matching in a
 -- single pass also handles short searches without a correlated scan per case.
 d:=substr(d,1,search_start-1)||$search$search_targets AS MATERIALIZED (
 SELECT c.id,c.item#>>'{meta,review_group,table}' table_key,
 (c.item#>>'{meta,review_group,entity_id}')::uuid entity_id
 FROM grouped_snapshot c
 WHERE nullif(btrim(p_search),'') IS NOT NULL AND c.item#>'{meta,review_group}' IS NOT NULL
 ), target_titles AS MATERIALIZED (
 SELECT g.id,t.title title FROM search_targets g JOIN public.events t ON t.id=g.entity_id WHERE g.table_key='events'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.venues t ON t.id=g.entity_id WHERE g.table_key='venues'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.organizations t ON t.id=g.entity_id WHERE g.table_key='organizations' AND (t.status='active' OR coalesce(api_private.is_admin(auth.uid()),false))
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.cities t ON t.id=g.entity_id WHERE g.table_key='cities'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.countries t ON t.id=g.entity_id WHERE g.table_key='countries'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.personalities t ON t.id=g.entity_id WHERE g.table_key='personalities'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.hotels t ON t.id=g.entity_id WHERE g.table_key='hotels'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.queer_villages t ON t.id=g.entity_id WHERE g.table_key='queer_villages'
 UNION ALL
 SELECT g.id,t.title title FROM search_targets g JOIN public.news_articles t ON t.id=g.entity_id WHERE g.table_key='news_articles'
 UNION ALL
 SELECT g.id,t.title title FROM search_targets g JOIN public.marketplace_listings t ON t.id=g.entity_id WHERE g.table_key='marketplace_listings'
 UNION ALL
 SELECT g.id,t.name title FROM search_targets g JOIN public.unified_tags t ON t.id=g.entity_id WHERE g.table_key='unified_tags'
 ), search_candidates AS MATERIALIZED (
 SELECT c.id FROM grouped_snapshot c LEFT JOIN target_titles t ON t.id=c.id
 WHERE nullif(btrim(p_search),'') IS NOT NULL AND c.active
 AND (strpos(lower(coalesce(t.title,c.item->>'title','')),lower(btrim(p_search)))>0
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(c.members) m
 WHERE strpos(lower(coalesce(m->>'title','')||' '||coalesce(m->>'subtitle','')),lower(btrim(p_search)))>0))
 )$search$||substr(d,search_end);
 filter_start:=position(E'   AND CASE\n' in d);
 filter_end:=position(E'\n ), paged AS MATERIALIZED' in d);
 if filter_start=0 or filter_end<=filter_start or position('WHERE source.id=a.id' in d)=0
 then raise exception 'Grouped search filter changed';end if;
 d:=substr(d,1,filter_start-1)||$filter$   AND (nullif(btrim(p_search),'') IS NULL OR a.id IN (SELECT id FROM search_candidates))$filter$||substr(d,filter_end);
 hydrate_start:=position('  SELECT c.*,p.safety_order,p.confidence_order FROM paged p' in d);
 hydrate_end:=position(E'\n )\n SELECT jsonb_build_object' in d);
 if hydrate_start=0 or hydrate_end<=hydrate_start
  or position('SELECT * FROM grouped_snapshot c WHERE c.id=p.id OFFSET 0' in d)=0
 then raise exception 'Grouped page hydration changed';end if;
 d:=substr(d,1,hydrate_start-1)||$hydrate$  SELECT c.*,
   CASE WHEN p_sort='priority' AND c.read_risk='safety' THEN 1 ELSE 0 END safety_order,
   CASE WHEN p_sort='confidence' THEN c.read_confidence END confidence_order
  FROM grouped_snapshot c WHERE c.id=ANY(ARRAY(SELECT id FROM paged))$hydrate$||substr(d,hydrate_end);
 execute d;
end $patch$;

notify pgrst,'reload schema';
commit;


