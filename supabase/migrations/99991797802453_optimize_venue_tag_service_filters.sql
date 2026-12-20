-- Keep exact tag counts on a narrow index and make sparse service filters indexable.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '10min';

create index if not exists venues_browse_tag_cover_idx
  on public.venues (is_featured, id)
  include (tags, safety_gated, verified, created_at)
  where duplicate_of_id is null and closed_at is null
    and review_status is distinct from 'archived'
    and data_source is distinct from 'refuge-restrooms'
    and cardinality(tags) > 0;

create index if not exists venues_browse_services_idx
  on public.venues using gin (services)
  where duplicate_of_id is null and closed_at is null;

-- functiondef-assert-ok: preserve the live RPC and patch only its filter predicates
-- and existing anonymous relevance shortcut.
do $patch$
declare
  signature regprocedure := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure;
  definition text := pg_get_functiondef(signature);
  tag_filter text := 'and (array_length(v_tags, 1) is null or v.tags && v_tags)';
  indexed_tag_filter text := 'and (array_length(v_tags, 1) is null or (cardinality(v.tags) > 0 and v.tags && v_tags))';
  shortcut_start text := '  -- Bound anonymous relevance before scoring the catalogue.';
  shortcut_end text := '  -- top-N shortcut:';
  shortcut text := substring(definition from position(shortcut_start in definition)
    for position(shortcut_end in definition) - position(shortcut_start in definition));
  shortcut_guard text := E'     and array_length(v_tags, 1) is null and array_length(v_amenities, 1) is null\n     and array_length(v_services, 1) is null and array_length(v_access, 1) is null';
  shortcut_candidate text := '        and (v_category is null or v.category = v_category)';
begin
  if length(definition) - length(replace(definition, tag_filter, '')) <> 2 * length(tag_filter)
     or shortcut is null
     or length(shortcut) - length(replace(shortcut, shortcut_guard, '')) <> length(shortcut_guard)
     or length(shortcut) - length(replace(shortcut, shortcut_candidate, '')) <> length(shortcut_candidate) then
    raise exception 'Venue filter optimization anchors changed';
  end if;

  -- The existing score bound still holds when the featured candidates satisfy
  -- the same tag and service filters as the ranked page.
  definition := replace(definition, shortcut, replace(
    replace(shortcut, shortcut_guard,
      '     and array_length(v_amenities, 1) is null and array_length(v_access, 1) is null'),
    shortcut_candidate, shortcut_candidate || E'\n        ' || indexed_tag_filter ||
      E'\n        and (array_length(v_services, 1) is null or v.services && v_services)'
  ));

  execute replace(definition, tag_filter, indexed_tag_filter);
end
$patch$;

commit;
