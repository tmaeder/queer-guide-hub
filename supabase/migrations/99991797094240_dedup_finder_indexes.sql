-- Dedup candidate finders: index the two steps that read their whole table.
--
-- The staging dedup drains (vn_drain_dedup, mp_drain_dedup) post to
-- pipeline-deduplicate, which calls a candidate finder once per staging row.
-- After the drains were re-enabled (99991797076850) both runs ended "partial":
-- no response within the drain's 120 s HTTP timeout, because the finder hit
-- PostgREST's 8 s statement timeout on row after row ("dedup-marketplace <id>:
-- canceling statement due to statement timeout" about every 10 s).
--
-- Measured on prod 2026-12-12, on the staging rows named in those log lines,
-- in rolled-back transactions:
--
-- 1. find_marketplace_duplicate_candidates: 31 s for one listing. Its last
--    step filters with `similarity(title_normalized, v) >= 0.80`, which no index
--    can serve, and title_normalized has no trigram index anyway. That step is
--    a seq scan scoring all 73,855 listings: 22.7 s alone. With a GIN trigram
--    index and the `%` operator in the filter: 0.5 s. Index build: 35 s.
--
-- 2. find_venue_duplicate_candidates: its address_exact step computes
--    dedup_house_number(address) and dedup_street_key(address) for all 120,676
--    venues: 32 s for one venue. With a btree on dedup_house_number(address):
--    0.4 ms (index scan on the house number, the street check is a filter on
--    the one or two rows it returns). Index build: 18 s.
--
-- The marketplace finder gets `title_normalized % v_title_norm` in front of the
-- existing similarity check in the title and brand steps. The trigram
-- threshold is set just below each step's own cut-off (0.79 for 0.80, 0.84 for
-- 0.85) and the exact `similarity(...) >= ` check stays, so each step returns
-- exactly the rows it returned before; `%` only lets the index find them.
-- set_config(..., true) is local to the calling transaction, which for this
-- function is one PostgREST RPC call.
--
-- Cost: a plain CREATE INDEX (a migration runs in a transaction, so not
-- CONCURRENTLY) blocks writes to the table while it builds, about 18-35 s at
-- today's load. Each build retries for its lock in 2 s attempts, as in
-- 99991797085497, so it never queues behind a long writer.
--
-- The finder is patched from its live definition (pg_get_functiondef) with
-- exactly-once anchors, so no other part of it can be reverted by this file.

-- db push does not provide a transaction for top-level SET LOCAL.
set statement_timeout = '10min';

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists marketplace_listings_title_normalized_trgm_idx
        on public.marketplace_listings using gin (title_normalized extensions.gin_trgm_ops);
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock marketplace_listings to build marketplace_listings_title_normalized_trgm_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists venues_dedup_house_number_idx
        on public.venues (public.dedup_house_number(address))
        where duplicate_of_id is null;
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock venues to build venues_dedup_house_number_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

do $patch$
declare
  v_src text := pg_get_functiondef(
    'public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)'::regprocedure);
  v_new text;
  v_pairs text[][] := array[
    -- title step: threshold, then the indexable operator in front of the exact check
    array[E'  RETURN QUERY\n    SELECT m.id, m.title, ''title_trigram''::text,',
          E'  PERFORM set_config(''pg_trgm.similarity_threshold'', ''0.79'', true);\n  RETURN QUERY\n    SELECT m.id, m.title, ''title_trigram''::text,'],
    array[E'    WHERE extensions.similarity(m.title_normalized, v_title_norm) >= 0.80\n',
          E'    WHERE m.title_normalized OPERATOR(extensions.%) v_title_norm\n      AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.80\n'],
    -- brand step: same, at its own 0.85 cut-off
    array[E'    RETURN QUERY\n      SELECT m.id, m.title, ''brand_title''::text,',
          E'    PERFORM set_config(''pg_trgm.similarity_threshold'', ''0.84'', true);\n    RETURN QUERY\n      SELECT m.id, m.title, ''brand_title''::text,'],
    array[E'      WHERE m.brand ILIKE p_brand\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.85\n',
          E'      WHERE m.brand ILIKE p_brand\n        AND m.title_normalized OPERATOR(extensions.%) v_title_norm\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.85\n']
  ];
  i int;
begin
  -- Already patched (re-run, or applied by hand first): nothing to do.
  if position('OPERATOR(extensions.%) v_title_norm' in v_src) > 0 then
    raise notice 'find_marketplace_duplicate_candidates already uses the trigram operator';
    return;
  end if;

  v_new := v_src;
  for i in 1 .. array_length(v_pairs, 1) loop
    if (length(v_new) - length(replace(v_new, v_pairs[i][1], ''))) / length(v_pairs[i][1]) <> 1 then
      raise exception 'find_marketplace_duplicate_candidates: anchor % does not occur exactly once', i;
    end if;
    v_new := replace(v_new, v_pairs[i][1], v_pairs[i][2]);
  end loop;

  execute v_new;
end
$patch$;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef(
    'public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)'::regprocedure),
    '--[^\n]*', '', 'g');
begin
  if to_regclass('public.marketplace_listings_title_normalized_trgm_idx') is null then
    raise exception 'marketplace_listings_title_normalized_trgm_idx was not created';
  end if;
  if to_regclass('public.venues_dedup_house_number_idx') is null then
    raise exception 'venues_dedup_house_number_idx was not created';
  end if;
  if (length(v_src) - length(replace(v_src, 'OPERATOR(extensions.%) v_title_norm', ''))) / 35 <> 2 then
    raise exception 'find_marketplace_duplicate_candidates should use the trigram operator in exactly two steps';
  end if;
  if position('>= 0.80' in v_src) = 0 or position('>= 0.85' in v_src) = 0 or position('>= 0.70' in v_src) = 0 then
    raise exception 'find_marketplace_duplicate_candidates lost an exact similarity cut-off';
  end if;
  if position('''0.79''' in v_src) = 0 or position('''0.84''' in v_src) = 0 then
    raise exception 'find_marketplace_duplicate_candidates does not set the trigram thresholds';
  end if;
end
$verify$;

reset statement_timeout;
