-- marketplace_due_for_tagging timed out, so marketplace tagging stopped.
--
-- marketplace_tag_backfill (daily 04:45) and marketplace_tag_llm (Sundays
-- 05:00) call marketplace-tag-backfill, which reads its work list from this
-- function. It ordered every active listing by
--   (tagged_at is not null), has_attributes, tagged_at nulls first, updated_at
-- where has_attributes is an EXISTS over the listing's mat-/occ-/vibe- tags.
-- No index serves that order, so each call read all 62k active listings:
-- EXPLAIN ANALYZE on production, 2026-12-12, 19.5s cold against the 8s
-- statement timeout, 66k buffers. The 04:45 run that day ended in a statement
-- timeout, and the newest tagged_at is 2026-12-04: tagging has not advanced
-- for 8 days, with 30,202 active listings untagged.
--
-- The order is four tiers, and this reads them one after another, stopping as
-- soon as the limit is filled:
--   1. untagged, no attribute tags, by updated_at
--   2. untagged, with attribute tags, by updated_at
--   3. tagged, no attribute tags, by tagged_at, updated_at
--   4. tagged, with attribute tags, by tagged_at, updated_at
-- Each tier walks an index in its order and tests attributes against one
-- hashed set (NOT IN over non-null ids, which stays as null-safe as the old
-- EXISTS), so a call reads about what it returns. Tier 1 measured on
-- production: 11k buffers, 1.3s on a busy database. Tiers 1-2 use the existing
-- marketplace_listings_updated_at_idx; tiers 3-4, which take over once the
-- untagged backlog is gone, get a partial index on tagged_at.
--
-- Same rows in the same order: compared on production against the old
-- function for 500 rows, every position agreed on the sort keys; the only
-- differences were inside 11 groups with identical updated_at, which neither
-- version ordered. id is now the final tiebreaker, so the order is
-- deterministic. Signature, columns and grants are unchanged.

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists marketplace_listings_tagged_order_idx
        on public.marketplace_listings (tagged_at, updated_at, id)
        where status = 'active' and tagged_at is not null;
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock marketplace_listings to build marketplace_listings_tagged_order_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

create or replace function public.marketplace_due_for_tagging(p_limit integer default 150)
returns table(id uuid, title text, description text, brand text, subcategory text,
              subcategory_slug text, content_rating text, community_owned_tags text[],
              lgbti_relevance_score numeric, has_attributes boolean)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_limit integer := greatest(1, least(p_limit, 500));
  v_left  integer := v_limit;
  v_got   integer;
begin
  -- Tier 1: untagged, no attribute tags.
  return query
    select l.id, l.title, l.description, l.brand, l.subcategory, l.subcategory_slug,
           l.content_rating, l.community_owned_tags, l.lgbti_relevance_score, false
    from public.marketplace_listings l
    where l.status = 'active' and l.tagged_at is null
      and l.id not in (
        select a.entity_id from public.unified_tag_assignments a
        join public.unified_tags t on t.id = a.tag_id
        where a.entity_type = 'marketplace_listing' and a.entity_id is not null
          and t.slug ~ '^(mat|occ|vibe)-')
    order by l.updated_at asc, l.id
    limit v_left;
  get diagnostics v_got = row_count;
  v_left := v_left - v_got;
  if v_left <= 0 then return; end if;

  -- Tier 2: untagged, with attribute tags.
  return query
    select l.id, l.title, l.description, l.brand, l.subcategory, l.subcategory_slug,
           l.content_rating, l.community_owned_tags, l.lgbti_relevance_score, true
    from public.marketplace_listings l
    where l.status = 'active' and l.tagged_at is null
      and l.id in (
        select a.entity_id from public.unified_tag_assignments a
        join public.unified_tags t on t.id = a.tag_id
        where a.entity_type = 'marketplace_listing' and a.entity_id is not null
          and t.slug ~ '^(mat|occ|vibe)-')
    order by l.updated_at asc, l.id
    limit v_left;
  get diagnostics v_got = row_count;
  v_left := v_left - v_got;
  if v_left <= 0 then return; end if;

  -- Tier 3: tagged, no attribute tags.
  return query
    select l.id, l.title, l.description, l.brand, l.subcategory, l.subcategory_slug,
           l.content_rating, l.community_owned_tags, l.lgbti_relevance_score, false
    from public.marketplace_listings l
    where l.status = 'active' and l.tagged_at is not null
      and l.id not in (
        select a.entity_id from public.unified_tag_assignments a
        join public.unified_tags t on t.id = a.tag_id
        where a.entity_type = 'marketplace_listing' and a.entity_id is not null
          and t.slug ~ '^(mat|occ|vibe)-')
    order by l.tagged_at asc, l.updated_at asc, l.id
    limit v_left;
  get diagnostics v_got = row_count;
  v_left := v_left - v_got;
  if v_left <= 0 then return; end if;

  -- Tier 4: tagged, with attribute tags.
  return query
    select l.id, l.title, l.description, l.brand, l.subcategory, l.subcategory_slug,
           l.content_rating, l.community_owned_tags, l.lgbti_relevance_score, true
    from public.marketplace_listings l
    where l.status = 'active' and l.tagged_at is not null
      and l.id in (
        select a.entity_id from public.unified_tag_assignments a
        join public.unified_tags t on t.id = a.tag_id
        where a.entity_type = 'marketplace_listing' and a.entity_id is not null
          and t.slug ~ '^(mat|occ|vibe)-')
    order by l.tagged_at asc, l.updated_at asc, l.id
    limit v_left;
end;
$function$;

revoke all on function public.marketplace_due_for_tagging(integer) from public, anon, authenticated;
grant execute on function public.marketplace_due_for_tagging(integer) to service_role;

do $verify$
declare
  v_src text;
begin
  -- P1: the tagged-order index exists with its predicate.
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'marketplace_listings_tagged_order_idx'
      and indexdef ilike '%(tagged_at, updated_at, id)%'
      and indexdef ilike '%status = ''active''%'
      and indexdef ilike '%tagged_at IS NOT NULL%'
  ) then
    raise exception 'P1 failed: marketplace_listings_tagged_order_idx missing or has the wrong predicate';
  end if;

  -- P2: the function reads tier by tier and never sorts all listings by an
  -- EXISTS again.
  v_src := pg_get_functiondef('public.marketplace_due_for_tagging(integer)'::regprocedure);
  if (length(v_src) - length(replace(v_src, 'return query', ''))) / length('return query') <> 4
     or (length(v_src) - length(replace(v_src, 'get diagnostics v_got = row_count', ''))) / length('get diagnostics v_got = row_count') <> 3
     or v_src ~* 'ORDER BY\s*\(\s*l\.tagged_at IS NOT NULL\s*\)' then
    raise exception 'P2 failed: marketplace_due_for_tagging is not the tiered read';
  end if;

  -- P3: still callable only by service_role.
  if has_function_privilege('anon', 'public.marketplace_due_for_tagging(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.marketplace_due_for_tagging(integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.marketplace_due_for_tagging(integer)', 'EXECUTE') then
    raise exception 'P3 failed: marketplace_due_for_tagging grants changed';
  end if;
end
$verify$;
