-- Anonymous, location-free relevance has a constant distance contribution.
-- A featured + verified venue scores at least .465; every non-featured venue
-- scores at most .415, even with maximum recency. Once the requested page can
-- be filled with featured + verified rows, no non-featured row can reach it.
-- Keep all featured rows (including unverified), scores, ties and exact totals.
-- Sparse categories, personalization, location and advanced filters retain the
-- existing general path. Never increase the public role's statement timeout.
-- functiondef-assert-ok: patch the live function at exactly-once anchors;
-- preserve existing comments, grants, owner, volatility and security settings.

begin;
set local lock_timeout = '5s';
-- Index builds need a DDL budget; restore session limits at commit.
set local statement_timeout = '10min';

create index if not exists venues_browse_order_idx
  on public.venues (is_featured desc, created_at desc)
  include (verified, safety_gated, review_status, data_source, category)
  where duplicate_of_id is null and closed_at is null;

-- Every public text-sort fallback otherwise sorts wide rows from a full scan.
create index if not exists venues_browse_name_idx
  on public.venues (name)
  include (safety_gated, review_status, data_source)
  where duplicate_of_id is null and closed_at is null;
create index if not exists venues_browse_category_name_idx
  on public.venues (category, name)
  include (safety_gated, review_status, data_source)
  where duplicate_of_id is null and closed_at is null;
create index if not exists venues_browse_city_name_idx
  on public.venues (city, name)
  include (safety_gated, review_status, data_source)
  where duplicate_of_id is null and closed_at is null;

-- Match the ranked RPC's existing substring predicates exactly, including
-- COALESCE's behavior for nullable descriptions/addresses and wildcard input.
create index if not exists venues_browse_search_idx
  on public.venues using gin (
    name extensions.gin_trgm_ops,
    (coalesce(description, '')) extensions.gin_trgm_ops,
    (coalesce(address, '')) extensions.gin_trgm_ops
  ) where duplicate_of_id is null and closed_at is null;

do $patch$
declare
  signature regprocedure := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure;
  definition text := pg_get_functiondef(signature);
  anchor text := E'  -- top-N shortcut:';
  shortcut text := $shortcut$
  -- Bound anonymous relevance before scoring the catalogue.
  if p_sort = 'relevance' and p_user_id is null
     and (p_lat is null or p_lng is null) and p_limit > 0 and p_offset >= 0
     and v_q is null and v_city is null and v_city_id is null
     and v_country_id is null and v_price is null and v_radius_km is null
     and array_length(v_tags, 1) is null and array_length(v_amenities, 1) is null
     and array_length(v_services, 1) is null and array_length(v_access, 1) is null
     and array_length(v_groups, 1) is null then
    v_only_featured := (select count(*) from (
      select 1 from public.venues v
      where v.is_featured and v.verified
        and v.review_status is distinct from 'archived'
        and v.data_source is distinct from 'refuge-restrooms'
        and v.duplicate_of_id is null and v.closed_at is null
        and (v_show_gated or v.safety_gated is not true)
        and (v_category is null or v.category = v_category)
      limit (p_limit::bigint + p_offset)
    ) candidates) >= p_limit::bigint + p_offset;
  end if;

$shortcut$;
begin
  if position('Bound anonymous relevance' in definition) > 0 then
    return;
  end if;
  if (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 1
     or position('and (not v_only_featured or v.is_featured)' in definition) = 0 then
    raise exception 'Venue relevance shortcut anchors changed';
  end if;
  execute replace(definition, anchor, shortcut || anchor);
end
$patch$;

-- Optional filters and sort keys need parameter-specific plans: a cached
-- generic plan cannot discard inactive branches or use their ordered indexes.
alter function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)
  set plan_cache_mode = force_custom_plan;

commit;
