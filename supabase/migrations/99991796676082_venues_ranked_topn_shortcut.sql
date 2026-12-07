-- rpc_venues_ranked: score only the rows that can reach the page when the sort
-- is created_at or featured and nothing filters the catalogue.
--
-- The /venues "New this month" (created_at) and "Editor's picks" (featured)
-- rails ask for 8 rows, yet the ranked CTE scored every visible venue first:
-- ~47k for anon, ~103k for a signed-in caller, who also sees safety-gated
-- rows. Measured 2026-12-07 as a signed-in user: created_at 7.0s, featured
-- 6.4s against the authenticated role's 8s statement_timeout, so the rails
-- came back empty.
--
-- Both sorts have a primary key that needs no scoring, so the top N can only
-- come from a small candidate set:
--   created_at  every row in the top N has created_at >= the Nth-newest
--               created_at (12 rows at that cutoff today). The cutoff comes
--               from venues_public_rank_inputs_idx, which carries created_at.
--   featured    if at least N rows are featured (672 today), the top N are all
--               featured, so only featured rows need scoring.
-- The ordering, the scores, distance_m and total_count are unchanged: the
-- restriction only removes rows that could not have been returned. It applies
-- only when no filter, search or radius narrows the catalogue, because the
-- cutoff is taken over the unfiltered visible set. Every other call runs the
-- general path as before.
--
-- The created_at cutoff and the created_at >= cutoff range both read
-- venues_public_created_at_idx (776 kB). It was built CONCURRENTLY on prod
-- before this migration, so the IF NOT EXISTS below is a no-op there.
--
-- functiondef-assert-ok: the patch block reads the LIVE body and re-executes it
-- after exactly-once anchor replaces, so it must keep the body's comments; the
-- verify block strips them.

create index if not exists venues_public_created_at_idx
  on public.venues (created_at desc)
  where duplicate_of_id is null and closed_at is null
    and data_source is distinct from 'refuge-restrooms';

do $patch$
declare
  v_sig regprocedure := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure;
  v_src text := pg_get_functiondef(v_sig);
  a1 text := E'  v_total bigint;';
  b1 text := E'  v_total bigint;\n  v_cut_created timestamptz;\n  v_only_featured boolean := false;';
  a2 text := E'\n  end if;\n\n  return query';
  b2 text := E'\n  end if;\n\n'
    || E'  -- top-N shortcut: see 99991796676082_venues_ranked_topn_shortcut\n'
    || E'  if v_q is null and v_category is null and v_city is null and v_city_id is null\n'
    || E'     and v_country_id is null and v_price is null and v_radius_km is null\n'
    || E'     and array_length(v_tags, 1) is null and array_length(v_amenities, 1) is null\n'
    || E'     and array_length(v_services, 1) is null and array_length(v_access, 1) is null\n'
    || E'     and array_length(v_groups, 1) is null and p_limit > 0 then\n'
    || E'    if p_sort = ''created_at'' then\n'
    || E'      select v.created_at into v_cut_created from public.venues v\n'
    || E'       where v.data_source is distinct from ''refuge-restrooms'' and v.duplicate_of_id is null\n'
    || E'         and v.closed_at is null and (v_show_gated or v.safety_gated is not true)\n'
    || E'       order by v.created_at desc nulls last\n'
    || E'       offset (p_limit + p_offset - 1) limit 1;\n'
    || E'    elsif p_sort = ''featured'' then\n'
    || E'      v_only_featured := (select count(*) from (select 1 from public.venues v\n'
    || E'        where v.is_featured and v.data_source is distinct from ''refuge-restrooms''\n'
    || E'          and v.duplicate_of_id is null and v.closed_at is null\n'
    || E'          and (v_show_gated or v.safety_gated is not true)\n'
    || E'        limit (p_limit + p_offset)) f) >= p_limit + p_offset;\n'
    || E'    end if;\n'
    || E'  end if;\n\n  return query';
  a3 text := E'      and (v_price is null or v.price_range = v_price)\n  ), filtered as (';
  b3 text := E'      and (v_price is null or v.price_range = v_price)\n'
    || E'      and (v_cut_created is null or v.created_at >= v_cut_created)\n'
    || E'      and (not v_only_featured or v.is_featured)\n  ), filtered as (';
begin
  if position('v_cut_created' in v_src) > 0 then
    raise notice 'rpc_venues_ranked already has the top-N shortcut';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, a1, ''))) / length(a1) <> 1
     or (length(v_src) - length(replace(v_src, a2, ''))) / length(a2) <> 1
     or (length(v_src) - length(replace(v_src, a3, ''))) / length(a3) <> 1 then
    raise exception 'rpc_venues_ranked anchors not found exactly once';
  end if;
  execute replace(replace(replace(v_src, a1, b1), a2, b2), a3, b3);
end
$patch$;

do $verify$
declare
  v_body text := regexp_replace(
    pg_get_functiondef('api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('v.created_at >= v_cut_created' in v_body) = 0
     or position('not v_only_featured or v.is_featured' in v_body) = 0 then
    raise exception 'rpc_venues_ranked top-N shortcut missing';
  end if;
  if not has_function_privilege('anon', 'public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)', 'execute') then
    raise exception 'anon lost execute on rpc_venues_ranked';
  end if;
end
$verify$;
