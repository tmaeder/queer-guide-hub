-- Adult and sensitive tags never become tag-page links on a label match alone.
--
-- api_private.check_catalogue_tag_batch (cron catalogue_knowledge_tag_check)
-- writes api_private.catalogue_tag_checks.linked_tags, which
-- public.get_catalogue_knowledge_links serves as the linked content on
-- /tags/:slug. Five of its six evidence arms already refuse adult, sensitive
-- and review-required tags (written/heading/topic through headline_eligible,
-- programme through an explicit check). The sixth, explicit_evidence, resolves
-- an entity's own labels (venue category, event tags, news-story tags) to a tag
-- BY NAME and checked nothing.
--
-- Measured on prod 2026-12-23: 36,570 restricted links; 25,540 of them are
-- backed by a unified_tag_assignments row (assigned through the reviewed
-- paths) and stay. The other 11,030 go, among them:
--   venue category `toilet` -> tag `toilet` (the human-toilet play role)  1,800
--     public restrooms shown on an adult kink page
--   news_story labels -> CABINS 1,285, stay-at-home-dominant 794,
--     dick-on-a-stick 589, e-stim-machine 440 (an air-pollution story in
--     Ghana carried "Dick On A Stick")
--   venue category `salon` -> the rope-social `salon` 66
-- Also removed, and correct in many cases: 2,737 events whose own tags say
-- `fetish` with no assignment. They stay visible on the event itself; an adult
-- tag reaches a tag page only through a reviewed assignment.
--
-- The rule lives in ONE function, used by the matcher, the one-shot
-- retraction and the sentinel, so the three cannot disagree. A restricted tag
-- is allowed when the entity carries an assignment of it, or when the tag is
-- the entity's own redirect (identity_evidence, 1 such tag).

create or replace function api_private.catalogue_tag_link_allowed(p_entity_id uuid, p_tag_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select not exists (
      select 1 from public.unified_tags t
      where t.id = p_tag_id
        and (t.is_adult or t.is_sensitive
          or t.enrichment_status #>> '{directory_review,require_assignment_review}' = 'true')
    )
    or exists (
      select 1 from public.unified_tag_assignments a
      where a.tag_id = p_tag_id and a.entity_id = p_entity_id
    )
    or exists (
      select 1 from public.unified_tags t
      where t.id = p_tag_id and t.publication_role = 'entity_redirect'
        and t.canonical_entity_id = p_entity_id
    )
$$;

revoke all on function api_private.catalogue_tag_link_allowed(uuid, uuid) from public, anon, authenticated;

-- A. Patch explicit_evidence in place, exactly once (the reviewed body is not
--    restated, so concurrent edits to other arms survive).
do $patch$
declare
  v_src text := pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure);
  v_from constant text := $a$        then v.unique_term else v.unique_non_attribute and not v.marketplace_attribute end
      and not exists ($a$;
  v_to constant text := $a$        then v.unique_term else v.unique_non_attribute and not v.marketplace_attribute end
      and api_private.catalogue_tag_link_allowed(s.entity_id,v.id)
      and not exists ($a$;
begin
  if position('api_private.catalogue_tag_link_allowed(s.entity_id,v.id)' in v_src) > 0 then
    raise notice 'explicit_evidence already gated';
  elsif (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'explicit_evidence anchor not found exactly once';
  else
    execute replace(v_src, v_from, v_to);
  end if;
end
$patch$;

-- The retraction and the sentinel scan most of catalogue_tag_checks; db push's
-- default statement timeout cancelled the first deploy at statement 3.
set statement_timeout = '15min';

-- B. Retract the links already written. Candidates are kept: they are the
--    record of what matched, and nothing renders them.
with bad as materialized (
  select c.content_type, c.entity_id
  from api_private.catalogue_tag_checks c
  cross join unnest(c.linked_tags) l(id)
  join public.unified_tags t on t.id = l.id
    and (t.is_adult or t.is_sensitive
      or t.enrichment_status #>> '{directory_review,require_assignment_review}' = 'true')
  where cardinality(c.linked_tags) > 0
    and not api_private.catalogue_tag_link_allowed(c.entity_id, l.id)
  group by c.content_type, c.entity_id
)
update api_private.catalogue_tag_checks c
set linked_tags = array(
  select l from unnest(c.linked_tags) l
  where api_private.catalogue_tag_link_allowed(c.entity_id, l)
  order by l
)
from bad b
where b.content_type = c.content_type and b.entity_id = c.entity_id;

-- C. Sentinel. Zero-invariant; coverage reported first so an empty table
--    cannot read as clean. Slow on a loaded instance (~35k buffers), so it is
--    served from the health_signal_snapshots rotation.
create or replace function public.catalogue_tag_link_signals()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with bad as materialized (
    select c.content_type, c.entity_id, t.slug
    from api_private.catalogue_tag_checks c
    cross join unnest(c.linked_tags) l(id)
    join public.unified_tags t on t.id = l.id
      and (t.is_adult or t.is_sensitive
        or t.enrichment_status #>> '{directory_review,require_assignment_review}' = 'true')
    where cardinality(c.linked_tags) > 0
      and not api_private.catalogue_tag_link_allowed(c.entity_id, l.id)
  )
  select jsonb_build_object(
    'probe_ok', true,
    'linked_rows', (select count(*) from api_private.catalogue_tag_checks where cardinality(linked_tags) > 0),
    'matcher_gated', position('catalogue_tag_link_allowed' in
      regexp_replace(pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0,
    'restricted_unassigned_links', (select count(*) from bad),
    'examples', coalesce((select jsonb_agg(e) from (
      select content_type || ':' || slug || ' x' || count(*) e from bad
      group by content_type, slug order by count(*) desc limit 5) x), '[]'::jsonb)
  )
$$;

revoke all on function public.catalogue_tag_link_signals() from public, anon, authenticated;
grant execute on function public.catalogue_tag_link_signals() to service_role;

do $names$
declare v text[] := public.health_signal_snapshot_names();
begin
  if not 'catalogue_tag_link_signals' = any(v) then
    execute format($f$create or replace function public.health_signal_snapshot_names()
      returns text[] language sql immutable as $b$ select %L::text[] $b$$f$,
      v || 'catalogue_tag_link_signals'::text);
  end if;
end
$names$;

-- D. Postconditions.
do $verify$
declare s jsonb := public.catalogue_tag_link_signals();
begin
  -- Only prod has catalogue checks; a fresh database (Critical paths, a11y suites) has none, so P1 cannot hold there.
  -- CI's database is a schema-only snapshot plus per-migration seeds: it holds a
  -- few dozen catalogue checks (measured: 40 linked rows), never prod's volume,
  -- so a bare "no rows" test let P1 abort every Critical paths run. Prod has
  -- hundreds of thousands; below 1,000 checks this is a seed, not a corpus.
  if (select count(*) from (select 1 from api_private.catalogue_tag_checks limit 1000) c) < 1000 then
    raise notice 'P1 skipped: fewer than 1,000 catalogue_tag_checks rows (seeded/fresh database)';
  elsif (s->>'linked_rows')::int < 100000 then
    raise exception 'P1 failed: only % linked rows — measuring nothing', s->>'linked_rows';
  end if;
  if (s->>'matcher_gated')::boolean is not true then
    raise exception 'P2 failed: check_catalogue_tag_batch does not call catalogue_tag_link_allowed';
  end if;
  if (s->>'restricted_unassigned_links')::int <> 0 then
    raise exception 'P3 failed: % restricted links remain (%)', s->>'restricted_unassigned_links', s->'examples';
  end if;
  if not 'catalogue_tag_link_signals' = any(public.health_signal_snapshot_names()) then
    raise exception 'P4 failed: sentinel not in the snapshot rotation';
  end if;
end
$verify$;

reset statement_timeout;
