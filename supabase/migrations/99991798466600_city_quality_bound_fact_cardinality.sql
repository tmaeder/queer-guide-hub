-- The global city quality helper was materialized once per snapshot, yet
-- its planner estimates amplified one-to-one fact joins to billions of rows.
-- Derive expensive normalized keys once in base and fence the final fact
-- cardinality to one row per canonical city before the subject detector.
-- All joined facts are unique by their join keys (grouped city ID, image
-- URL, description hash, phash, or country/name); DISTINCT ON b.id is
-- therefore redundant for actual data, but supplies a planner cardinality
-- fence. Grouped reuse counts remain GLOBAL, not per city slice.
-- This patch never changes the public view, quality rules, scores, schedules,
-- existing reviews, automation state or snapshots. No automatic resume.
do $patch$
declare
  v_oid oid := to_regprocedure('public._city_quality_full_profile()');
  v_src text;
  v_before_meta jsonb;
  v_view text := pg_get_viewdef('public.city_quality_profile'::regclass, true);
  p record;
  n integer;
begin
  if v_oid is null then raise exception 'City quality helper is missing'; end if;
  select pg_get_functiondef(v_oid), to_jsonb(proc)-'prosrc'-'prosqlbody'
    into v_src, v_before_meta from pg_proc proc where oid=v_oid;
  if position('facts_raw AS MATERIALIZED (' in v_src)>0
     and position('base.normalized_description_hash' in v_src)>0
     and position('FROM facts_raw f' in v_src)>0 then return; end if;
  for p in select * from (values
    ($old$WITH base AS MATERIALIZED (
         SELECT c.id,$old$, $new$WITH base AS MATERIALIZED (
         SELECT raw.*,
            canonicalise_image_url(raw.selected_image_url) AS canonical_image_url,
            encode(digest(lower(regexp_replace(btrim(raw.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text) AS normalized_description_hash
         FROM (
         SELECT c.id,$new$, 1),
    ($old$          WHERE c.duplicate_of_id IS NULL
        ), image_url_usage$old$, $new$          WHERE c.duplicate_of_id IS NULL
         ) raw
        ), image_url_usage$new$, 1),
    ($old$canonicalise_image_url(base.selected_image_url)$old$, $new$base.canonical_image_url$new$, 2),
    ($old$encode(digest(lower(regexp_replace(btrim(base.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text)$old$, $new$base.normalized_description_hash$new$, 2),
    ($old$iu.canonical_url = canonicalise_image_url(b.selected_image_url)$old$, $new$iu.canonical_url = b.canonical_image_url$new$, 1),
    ($old$du.description_hash = encode(digest(lower(regexp_replace(btrim(b.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text)$old$, $new$du.description_hash = b.normalized_description_hash$new$, 1),
    ($old$), facts AS MATERIALIZED (
         SELECT b.id,$old$, $new$), facts_raw AS MATERIALIZED (
         SELECT DISTINCT ON (b.id) b.id,$new$, 1),
    ($old$            encode(digest(COALESCE(b.description, ''::text), 'sha256'::text), 'hex'::text) AS current_description_hash,
    CASE WHEN b.seo_indexable AND NULLIF(btrim(b.description), ''::text) IS NOT NULL
      THEN public.city_description_is_wrong_subject(b.description)
      ELSE false END AS description_wrong_subject_cached$old$, $new$            encode(digest(COALESCE(b.description, ''::text), 'sha256'::text), 'hex'::text) AS current_description_hash$new$, 1),
    ($old$             LEFT JOIN duplicate_reviews dr ON dr.city_id = b.id
        ), assessed AS ($old$, $new$             LEFT JOIN duplicate_reviews dr ON dr.city_id = b.id
        ), facts AS MATERIALIZED (
         SELECT f.*,
            CASE WHEN f.seo_indexable AND NULLIF(btrim(f.description), ''::text) IS NOT NULL
              THEN public.city_description_is_wrong_subject(f.description)
              ELSE false END AS description_wrong_subject_cached
           FROM facts_raw f
        ), assessed AS ($new$, 1)
  ) parts(old_text, new_text, expected)
  loop
    n := (length(v_src)-length(replace(v_src,p.old_text,'')))/length(p.old_text);
    if n <> p.expected then
      raise exception 'City quality helper anchor changed: % (% expected, % found)', left(p.old_text,80),p.expected,n;
    end if;
    v_src := replace(v_src,p.old_text,p.new_text);
  end loop;
  execute v_src;
  if v_before_meta is distinct from (
       select to_jsonb(proc)-'prosrc'-'prosqlbody' from pg_proc proc where oid=v_oid
     ) or v_view is distinct from pg_get_viewdef('public.city_quality_profile'::regclass,true) then
    raise exception 'City quality helper attributes or public view changed';
  end if;
end
$patch$;
