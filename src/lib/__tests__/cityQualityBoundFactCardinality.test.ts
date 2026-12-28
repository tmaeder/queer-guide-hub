import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { expect, it } from 'vitest';

const patch = readFileSync(resolve(process.cwd(), 'supabase/migrations/99991798465420_city_quality_bound_fact_cardinality.sql'), 'utf8');

// Production expressions and join keys of the changed query fragment, with
// only unrelated quality columns/tables omitted. The migration itself runs
// against the actual function definition including its exact SQL anchors.
const detector = String.raw`CREATE OR REPLACE FUNCTION public.city_description_is_wrong_subject(p_description text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(p_description, '') ~*
      '\m(may|can)([[:space:]]+also)?[[:space:]]+refer[[:space:]]+to[[:space:]]*:'
    or coalesce(p_description, '') ~*
      '^[[:space:]]*[^.!?]{0,180}\m(refers to multiple|is a disambiguation)\M'
    or coalesce(p_description, '') ~*
      '(^|[[:space:]])(as an ai|i cannot provide|provided sources do not contain|sources do not provide)([[:space:][:punct:]]|$)';
$function$
`;
const canonicalise = String.raw`CREATE OR REPLACE FUNCTION public.canonicalise_image_url(p_url text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with t as (select regexp_replace(coalesce(trim(p_url), ''), '[?#].*$', '') as stripped),
  s as (select stripped, case when stripped ~ '^[a-z]+://' then position('/' in substring(stripped from position('://' in stripped) + 3)) else 0 end as path_offset from t),
  parts as (
    select stripped, path_offset,
      case when path_offset > 0 then substring(stripped from 1 for position('://' in stripped) + 2 + path_offset - 1) else stripped end as scheme_host,
      case when path_offset > 0 then substring(stripped from position('://' in stripped) + 2 + path_offset) else '' end as path_part
    from s
  )
  select nullif(lower(scheme_host) ||
    case when path_part = '' then '' when right(path_part, 1) = '/' then left(path_part, length(path_part) - 1) else path_part end, '') from parts
$function$
`;
const helperBody = String.raw` WITH base AS MATERIALIZED (
         SELECT c.id,
            c.name,
            c.country_id,
            c.seo_indexable,
            c.description,
            COALESCE(NULLIF(btrim(c.curated_image_url), ''::text),
                CASE
                    WHEN NOT COALESCE(c.image_flagged, false) THEN NULLIF(btrim(c.image_url), ''::text)
                    ELSE NULL::text
                END) AS selected_image_url
           FROM cities c
          WHERE c.duplicate_of_id IS NULL
        ), image_url_usage AS (
         SELECT canonicalise_image_url(base.selected_image_url) AS canonical_url,
            count(*)::integer AS city_count,
            count(DISTINCT base.country_id)::integer AS country_count
           FROM base
          WHERE base.selected_image_url IS NOT NULL
          GROUP BY (canonicalise_image_url(base.selected_image_url))
        ), description_usage AS (
         SELECT encode(digest(lower(regexp_replace(btrim(base.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text) AS description_hash,
            count(*)::integer AS city_count,
            count(DISTINCT base.country_id)::integer AS country_count
           FROM base
          WHERE NULLIF(btrim(base.description), ''::text) IS NOT NULL
          GROUP BY (encode(digest(lower(regexp_replace(btrim(base.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text))
        ), duplicate_reviews AS (
         SELECT city_id, count(*) AS pending_count
           FROM review_queue
          GROUP BY city_id
        ), facts AS MATERIALIZED (
         SELECT b.id,
            b.description,
            b.seo_indexable,
            b.selected_image_url,
            iu.city_count AS duplicate_image_count,
            iu.country_count AS duplicate_image_country_count,
            du.city_count AS duplicate_description_count,
            du.country_count AS duplicate_description_country_count,
            COALESCE(dr.pending_count,0) AS pending_count,
            encode(digest(COALESCE(b.description, ''::text), 'sha256'::text), 'hex'::text) AS current_description_hash,
    CASE WHEN b.seo_indexable AND NULLIF(btrim(b.description), ''::text) IS NOT NULL
      THEN public.city_description_is_wrong_subject(b.description)
      ELSE false END AS description_wrong_subject_cached
           FROM base b
             LEFT JOIN image_url_usage iu ON iu.canonical_url = canonicalise_image_url(b.selected_image_url)
             LEFT JOIN description_usage du ON du.description_hash = encode(digest(lower(regexp_replace(btrim(b.description), '[[:space:]]+'::text, ' '::text, 'g'::text)), 'sha256'::text), 'hex'::text)
             LEFT JOIN duplicate_reviews dr ON dr.city_id = b.id
        ), assessed AS (
          SELECT id,selected_image_url,duplicate_image_count,duplicate_image_country_count,
            duplicate_description_count,duplicate_description_country_count,pending_count,
            current_description_hash,description_wrong_subject_cached
          FROM facts
        ) SELECT * FROM assessed
`;

it('preserves global duplicate counts, image and description semantics and one row per city', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(`
      create extension pgcrypto;
      create schema extensions;
      create table public.cities (
        id integer primary key, name text, country_id integer, seo_indexable boolean,
        description text, curated_image_url text, image_url text, image_flagged boolean,
        duplicate_of_id integer
      );
      create table public.review_queue (city_id integer);
      create view public.city_quality_profile as
        select id, null::text as selected_image_url, null::integer as duplicate_image_count,
          null::integer as duplicate_image_country_count, null::integer as duplicate_description_count,
          null::integer as duplicate_description_country_count, null::bigint as pending_count,
          null::text as current_description_hash, null::boolean as description_wrong_subject_cached
        from cities;
      insert into cities values
        (1,'One',1,true,'Sample town description','https://EXAMPLE.TEST/pic.jpg/?size=80','https://elsewhere.test/image',false,null),
        (2,'Two',2,true,' sample  TOWN description ',null,'https://example.test/pic.jpg#crop',false,null),
        (3,'Three',1,true,null,null,'https://example.test/pic.jpg',true,null),
        (4,'Four',1,true,'This is a disambiguation page.',null,null,false,null),
        (5,'Five',1,false,'This is a disambiguation page.',null,null,false,null),
        (6,'Six',2,true,'Sample town description',null,'https://example.test/pic.jpg',false,2),
        (7,'Seven',null,true,'  ',null,'',false,null);
      insert into review_queue values (1),(1),(4);
    `);
    await db.exec(detector);
    await db.exec(canonicalise);
    await db.exec(`
      create function public._city_quality_full_profile()
        returns setof public.city_quality_profile
        language sql stable security invoker set search_path to public, extensions, pg_temp
        as $function$${helperBody}$function$;
    `);
    const readRows = async () => (await db.query<Record<string, unknown>>(
      'select * from public._city_quality_full_profile() order by id',
    )).rows;
    const before = await readRows();
    const viewBefore = (await db.query("select pg_get_viewdef('public.city_quality_profile'::regclass,true) def")).rows;
    expect(before).toHaveLength(6);
    expect(before[0]).toMatchObject({
      id: 1, selected_image_url: 'https://EXAMPLE.TEST/pic.jpg/?size=80',
      duplicate_image_count: 2, duplicate_image_country_count: 2,
      duplicate_description_count: 2, duplicate_description_country_count: 2,
      pending_count: 2,
    });
    expect(before[2].selected_image_url).toBeNull();
    expect(before[3].description_wrong_subject_cached).toBe(true);
    expect(before[4].description_wrong_subject_cached).toBe(false);
    await db.exec(patch);
    expect(await readRows()).toEqual(before);
    expect((await db.query("select pg_get_viewdef('public.city_quality_profile'::regclass,true) def")).rows)
      .toEqual(viewBefore);
    await db.exec(patch);
    expect(await readRows()).toEqual(before);
  } finally {
    await db.close();
  }
}, 30_000);
