-- mp_drain_dedup: stop find_marketplace_duplicate_candidates timing out.
--
-- Measured on prod, 2026-12-13. Every hourly mp_drain_dedup run since
-- 2026-12-12 19:12 closed "partial": the pg_net call to pipeline-deduplicate
-- hit its 120 s limit. pipeline-deduplicate logged
--   dedup-marketplace <id>: canceling statement due to statement timeout
-- for item after item: the candidate RPC took ~9.4 s for an ordinary
-- cherrykitten listing, over PostgREST's 8 s statement timeout. Per branch,
-- for that listing (cherrykitten.com holds 8,175 listings):
--   source_entity_id      2 ms
--   external_url      1,319 ms   no index on external_url: a full scan
--   despaced_exact       19 ms
--   domain_title      4,727 ms   similarity() computed for every listing of
--                                the merchant, without the trigram index
--   brand_title         694 ms
--   title_trigram       312 ms
--
-- Two changes:
-- 1. A btree index on marketplace_listings(external_url).
-- 2. domain_title filters with the trigram operator first, at threshold 0.69,
--    so the GIN index on title_normalized narrows the rows; the existing
--    similarity >= 0.70 check still decides, so the result set is unchanged.
--    (99991797094240 did the same for brand_title and title_trigram.)
-- With both, in a rolled-back transaction on prod: external_url 73 ms,
-- domain_title 690 ms, and the whole RPC over the 12 oldest pending items
-- averaged 1.3 s (max 2.4 s), returning the same candidates.
--
-- 3. The hourly backstop drains 40 items instead of 100. At ~1.3 s per item
--    for this RPC alone, plus the semantic search and embeddings, 100 items
--    still cannot finish inside the 120 s pg_net timeout. The registry
--    command is edited (and its pre-backstop copy, so a revert does not bring
--    100 back); sync_automations_to_cron() applies it to pg_cron.
--
-- pipeline-deduplicate now leaves an item pending when this RPC fails rather
-- than classifying it on the semantic signal alone (same PR).

set statement_timeout = '10min';

do $idx$
declare
  v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists marketplace_listings_external_url_idx
        on public.marketplace_listings (external_url);
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then
        raise exception 'could not lock marketplace_listings to build marketplace_listings_external_url_idx in 20 attempts; re-run the deploy';
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$idx$;

do $patch$
declare
  v_def text;
  v_code text;
  v_from text;
  v_to text;
  v_count int;
  v_pairs text[][] := array[
    array[E'    RETURN QUERY\n      SELECT m.id, m.title, ''domain_title''::text,',
          E'    PERFORM set_config(''pg_trgm.similarity_threshold'', ''0.69'', true);\n    RETURN QUERY\n      SELECT m.id, m.title, ''domain_title''::text,'],
    array[E'      WHERE m.merchant_domain = p_merchant_domain\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.70\n',
          E'      WHERE m.merchant_domain = p_merchant_domain\n        AND m.title_normalized OPERATOR(extensions.%) v_title_norm\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.70\n']
  ];
  i int;
begin
  if to_regprocedure('public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)') is null then
    raise notice 'mp_dedup_finder_timeouts: function absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef(
    'public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef(
    'public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');

  -- Already patched (re-run): nothing to do.
  if strpos(v_code, E'p_merchant_domain\n        AND m.title_normalized OPERATOR(extensions.%) v_title_norm') > 0 then
    raise notice 'mp_dedup_finder_timeouts: already patched';
    return;
  end if;

  for i in 1 .. array_length(v_pairs, 1) loop
    v_from := v_pairs[i][1];
    v_to := v_pairs[i][2];
    v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
    if v_count <> 1 then
      raise exception 'mp_dedup_finder_timeouts: anchor % found % times', i, v_count;
    end if;
    v_def := replace(v_def, v_from, v_to);
  end loop;

  execute v_def;
end
$patch$;

-- The hourly backstop: 100 -> 40 items per call.
do $batch$
declare
  v_cmd text;
  v_orig text;
begin
  select action->>'command', action#>>'{ingestion_queue_original,command}'
    into v_cmd, v_orig
    from public.admin_automations where slug = 'mp_drain_dedup';
  if v_cmd is null then
    raise notice 'mp_dedup_finder_timeouts: mp_drain_dedup has no command, skipped';
    return;
  end if;
  if strpos(v_cmd, '"batch_size":40') > 0 then
    raise notice 'mp_dedup_finder_timeouts: batch already 40';
    return;
  end if;
  if (length(v_cmd) - length(replace(v_cmd, '"batch_size":100', ''))) / length('"batch_size":100') <> 1 then
    raise exception 'mp_dedup_finder_timeouts: expected one "batch_size":100 in the mp_drain_dedup command';
  end if;

  update public.admin_automations
     set action = jsonb_set(action, '{command}', to_jsonb(replace(v_cmd, '"batch_size":100', '"batch_size":40')))
   where slug = 'mp_drain_dedup';

  if v_orig is not null and strpos(v_orig, '"batch_size":100') > 0 then
    update public.admin_automations
       set action = jsonb_set(action, '{ingestion_queue_original,command}',
                              to_jsonb(replace(v_orig, '"batch_size":100', '"batch_size":40')))
     where slug = 'mp_drain_dedup';
  end if;
  -- The pre-backstop copy also keeps its own action object.
  update public.admin_automations
     set action = jsonb_set(action, '{ingestion_queue_original,action,command}',
                            to_jsonb(replace(action#>>'{ingestion_queue_original,action,command}',
                                             '"batch_size":100', '"batch_size":40')))
   where slug = 'mp_drain_dedup'
     and strpos(coalesce(action#>>'{ingestion_queue_original,action,command}', ''), '"batch_size":100') > 0;
end
$batch$;

do $verify$
declare
  v_code text;
begin
  if to_regclass('public.marketplace_listings_external_url_idx') is null then
    raise exception 'mp_dedup_finder_timeouts: marketplace_listings_external_url_idx missing';
  end if;
  if to_regprocedure('public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)') is not null then
    v_code := regexp_replace(pg_get_functiondef(
      'public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)'::regprocedure),
      '--[^' || chr(10) || ']*', '', 'g');
    if strpos(v_code, E'p_merchant_domain\n        AND m.title_normalized OPERATOR(extensions.%) v_title_norm\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.70') = 0
       or strpos(v_code, E'PERFORM set_config(''pg_trgm.similarity_threshold'', ''0.69'', true);\n    RETURN QUERY\n      SELECT m.id, m.title, ''domain_title''') = 0 then
      raise exception 'mp_dedup_finder_timeouts: domain_title patch not present in the live definition';
    end if;
  end if;
  if exists (select 1 from public.admin_automations
              where slug = 'mp_drain_dedup' and action->>'command' like '%"batch_size":100%') then
    raise exception 'mp_dedup_finder_timeouts: mp_drain_dedup still drains 100 items';
  end if;
end
$verify$;
