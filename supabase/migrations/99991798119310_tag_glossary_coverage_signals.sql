-- Glossary coverage: a count the nightly health check can watch, and a fix to
-- the photo sentinel that has been red since the first human approvals.
--
-- MEASURED 2026-12-24 (prod, unified_tags status='active'): 7,542 terms,
-- 7,517 with no image (99.7%), 0 with no description, 53 with a description
-- under 40 characters. The interests & boundaries checklist links ~154 terms
-- (kink_items.glossary_tag_slug); 153 of them have no image and only 13 are
-- indexable, so tag-imagery's search tiers -- whose work list filters
-- seo_indexable = true -- can never reach the other 141. Nothing reported any
-- of this: tag_image_signals() counts defects in PUBLISHED images, and a
-- corpus with no images has no defects.
--
-- 1. tag_image_signals().legacy_tag_links counted EVERY tag row in
--    image_asset_links. The approve path (_apply_review_value's tag_image arm)
--    inserts a role='cover' link for each approved photo, so the 25 approvals
--    of 2026-11-29 turned the key to 25, and check-pipeline-health.mjs
--    hard-fails on any non-zero there. Measured: all 25 links are role='cover',
--    on a tag whose image_url equals the asset url -- i.e. exactly the links
--    the contract wants. "Legacy" now means what the key was written for: a
--    tag link that is not the cover of a tag currently showing that asset.
--    PATCHED from pg_get_functiondef with an exactly-once anchor, not restated.
--
-- 2. tag_glossary_coverage_signals(): standalone (restating the photo
--    sentinel to add counters is a merge-collision surface), service_role
--    only. Coverage is a BACKLOG, so the health check only warns on it; it
--    hard-fails on a broken probe, since a dead probe and a clean corpus both
--    read as numbers.

-- 3. Seven kink_items still linked to MERGED tags (anal-fingering, anal-fisting,
--    body-hair, electrostimulation, erotic-hypnosis, face-slapping,
--    light-bondage -- merged 2026-12-17/18), so the checklist linked to pages
--    that do not render. Repointed by FOLLOWING merged_into_id to an active
--    target, never by a frozen list, so a link merged later heals the same way
--    on the next migration that runs this, and a link someone already fixed is
--    left alone.

-- 4. Envato Elements becomes an image source. Its licence, like Pexels' and
--    Unsplash's, bars showing an identifiable person beside a sensitive
--    subject, so it is NOT added to the stock-on-adult refusal -- the catalogue
--    is full of object-only flat lays that suit adult terms -- and is accepted
--    instead ONLY through tag-imagery's curated tier, where a person has looked
--    at the picture (tag-image-guard.ts refuses an uncurated Envato file).
--    tag_image_signals().unknown_source carried its own copy of the vocabulary
--    and had already drifted: it lacked 'editorial', which the contract
--    accepts. Both copies are patched to the same list here.

set local lock_timeout = '5s';

do $$
declare
  v_src text := pg_get_functiondef('public.tag_image_signals()'::regprocedure);
  v_from text := E'    ''legacy_tag_links'', count(*),\n';
  v_to text := E'    ''legacy_tag_links'', count(*) filter (where role is distinct from ''cover'' or not exists (\n'
            || E'      select 1 from public.unified_tags t join public.image_assets a on a.id = image_asset_links.asset_id\n'
            || E'       where t.id = image_asset_links.entity_id and t.image_url = a.url)),\n';
begin
  if position('role is distinct from ''cover''' in regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise notice 'legacy_tag_links already scoped; skipping';
  elsif (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'tag_image_signals anchor (legacy_tag_links) not found exactly once';
  else
    execute replace(v_src, v_from, v_to);
  end if;
end $$;

do $$
declare
  v_src text;
  v_from text;
begin
  if position('''envato''' in regexp_replace(pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    v_src := pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure);
    v_from := $q$('wikidata:p18', 'wikimedia', 'pexels', 'unsplash', 'editorial')$q$;
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'enforce_tag_image_contract source-list anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, $q$('wikidata:p18', 'wikimedia', 'pexels', 'unsplash', 'editorial', 'envato')$q$);
  end if;

  if position('''envato''' in regexp_replace(pg_get_functiondef('public.tag_image_signals()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    v_src := pg_get_functiondef('public.tag_image_signals()'::regprocedure);
    v_from := $q$('wikidata:p18', 'wikimedia', 'pexels', 'unsplash')$q$;
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'tag_image_signals source-list anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, $q$('wikidata:p18', 'wikimedia', 'pexels', 'unsplash', 'editorial', 'envato')$q$);
  end if;
end $$;

create or replace function public.tag_glossary_coverage_signals()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $fn$
  with active as (
    select t.* from public.unified_tags t where t.status = 'active'
  ), checklist as (
    select distinct a.* from active a
      join public.kink_items k on k.glossary_tag_slug = a.slug
  )
  select jsonb_build_object(
    'probe_ok', true,
    'active_total', (select count(*) from active),
    'no_image', (select count(*) from active where image_url is null),
    'no_image_indexable', (select count(*) from active where image_url is null and seo_indexable),
    'no_description', (select count(*) from active
                        where coalesce(nullif(btrim(description), ''), nullif(btrim(short_description), '')) is null),
    'thin_description', (select count(*) from active where length(btrim(coalesce(description, ''))) < 40),
    'checklist_total', (select count(*) from checklist),
    'checklist_no_image', (select count(*) from checklist where image_url is null),
    'checklist_thin_description', (select count(*) from checklist where length(btrim(coalesce(description, ''))) < 40),
    'checklist_inactive_targets', (select count(distinct k.glossary_tag_slug) from public.kink_items k
                                     where k.glossary_tag_slug is not null
                                       and not exists (select 1 from active a where a.slug = k.glossary_tag_slug)),
    'image_review_open', (select count(*) from public.entity_review_queue
                           where entity_type = 'tag' and field = 'image_url' and status = 'open')
  )
$fn$;

revoke all on function public.tag_glossary_coverage_signals() from public, anon, authenticated;
grant execute on function public.tag_glossary_coverage_signals() to service_role;

update public.kink_items k
   set glossary_tag_slug = m.slug
  from public.unified_tags t
  join public.unified_tags m on m.id = t.merged_into_id and m.status = 'active'
 where t.slug = k.glossary_tag_slug
   and t.status = 'merged';

do $verify$
declare
  v jsonb := public.tag_glossary_coverage_signals();
  l jsonb := public.tag_image_signals();
begin
  if coalesce((v->>'probe_ok')::boolean, false) is not true or (v->>'active_total')::int <= 0 then
    raise exception 'P1 failed: coverage probe returned nothing: %', v;
  end if;
  if position('role is distinct from ''cover''' in regexp_replace(pg_get_functiondef('public.tag_image_signals()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P2 failed: legacy_tag_links is still unscoped';
  end if;
  if has_function_privilege('anon', 'public.tag_glossary_coverage_signals()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tag_glossary_coverage_signals()', 'EXECUTE') then
    raise exception 'P3 failed: coverage sentinel is callable by anon/authenticated';
  end if;
  if exists (select 1 from public.kink_items k
               join public.unified_tags t on t.slug = k.glossary_tag_slug
               join public.unified_tags m on m.id = t.merged_into_id and m.status = 'active'
              where t.status = 'merged') then
    raise exception 'P5 failed: a kink_item still links to a merged tag with an active target';
  end if;
  if position('''envato''' in regexp_replace(pg_get_functiondef('public.enforce_tag_image_contract()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('''envato''' in regexp_replace(pg_get_functiondef('public.tag_image_signals()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P6 failed: envato is not in both copies of the image-source vocabulary';
  end if;
  if l->>'legacy_tag_links' is null then
    raise exception 'P4 failed: tag_image_signals lost legacy_tag_links';
  end if;
end $verify$;
