-- rpc_venues_ranked: p_with_total, so a caller that ignores total_count can skip
-- the exact count.
--
-- The /venues rails ("New this month", "Editor's picks") call this as anon with
-- p_limit 8 and never read total_count, yet every call paid for an exact
-- count over the public venue catalogue before ranking. Measured 2026-12-07: that
-- count alone took ~1s under load, the whole call 2.7-4.2s, and anon's
-- statement_timeout is 3s, so most rail calls returned 500 and the rails
-- rendered empty (e2e/offscreen-discovery.spec.ts).
--
-- p_with_total defaults to true, so /venues' paginated list (useVenues reads
-- total_count) and any cached bundle that omits the argument behave exactly as
-- before. With false, total_count is NULL and nothing else changes.
--
-- Adding an argument means a new signature. CREATE OR REPLACE cannot change
-- the argument list, and leaving the old 7-arg overload beside the new one makes
-- a named PostgREST call ambiguous (42725), so both functions are dropped and
-- recreated in one transaction, with their grants and comments restored.
-- The api_private body is patched from the LIVE definition at exactly-once
-- anchors rather than restated, so edits other migrations made to it survive.
--
-- functiondef-assert-ok: the patch block reads the LIVE body and re-executes it
-- after exactly-once anchor replaces, so it must keep the body's comments; the
-- verify block strips them.

set local lock_timeout = '5s';

do $patch$
declare
  v_old   regprocedure;
  v_src   text;
  v_c_pub text;
  v_c_prv text;
  a1 text := E'p_offset integer DEFAULT 0)\n RETURNS';
  b1 text := E'p_offset integer DEFAULT 0, p_with_total boolean DEFAULT true)\n RETURNS';
  a2 text := E'begin\n  select count(*) into v_total';
  b2 text := E'begin\n  if p_with_total then\n  select count(*) into v_total';
  a3 text := E'\n\n  return query';
  b3 text := E'\n  end if;\n\n  return query';
begin
  if to_regprocedure('api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)') is not null then
    raise notice 'rpc_venues_ranked already takes p_with_total';
    return;
  end if;

  v_old := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)'::regprocedure;
  v_src := pg_get_functiondef(v_old);
  v_c_prv := obj_description(v_old, 'pg_proc');
  v_c_pub := obj_description('public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)'::regprocedure, 'pg_proc');

  if (length(v_src) - length(replace(v_src, a1, ''))) / length(a1) <> 1
     or (length(v_src) - length(replace(v_src, a2, ''))) / length(a2) <> 1
     or (length(v_src) - length(replace(v_src, a3, ''))) / length(a3) <> 1 then
    raise exception 'rpc_venues_ranked anchors not found exactly once';
  end if;
  v_src := replace(replace(replace(v_src, a1, b1), a2, b2), a3, b3);

  drop function public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer);
  drop function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer);

  execute v_src;

  create function public.rpc_venues_ranked(
    p_user_id uuid DEFAULT NULL::uuid, p_lat numeric DEFAULT NULL::numeric,
    p_lng numeric DEFAULT NULL::numeric, p_filters jsonb DEFAULT '{}'::jsonb,
    p_sort text DEFAULT 'relevance'::text, p_limit integer DEFAULT 24,
    p_offset integer DEFAULT 0, p_with_total boolean DEFAULT true)
   RETURNS TABLE(venue jsonb, score numeric, distance_m numeric, total_count bigint)
   LANGUAGE sql
   STABLE
   SET search_path TO ''
  AS $function$SELECT * FROM api_private.rpc_venues_ranked(p_user_id => $1, p_lat => $2, p_lng => $3, p_filters => $4, p_sort => $5, p_limit => $6, p_offset => $7, p_with_total => $8)$function$;

  revoke all on function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) from public;
  revoke all on function public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) from public;
  grant execute on function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) to anon, authenticated, service_role;
  grant execute on function public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) to anon, authenticated, service_role;

  if v_c_prv is not null then
    execute format('comment on function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) is %L', v_c_prv);
  end if;
  if v_c_pub is not null then
    execute format('comment on function public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean) is %L', v_c_pub);
  end if;
end
$patch$;

do $verify$
declare
  v_body text := regexp_replace(
    pg_get_functiondef('api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if to_regprocedure('public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)') is not null
     or to_regprocedure('api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer)') is not null then
    raise exception 'old 7-arg rpc_venues_ranked overload still present (named calls would be ambiguous)';
  end if;
  if position('if p_with_total then' in v_body) = 0 or position('select count(*) into v_total' in v_body) = 0 then
    raise exception 'rpc_venues_ranked lost its optional total count';
  end if;
  if not has_function_privilege('anon', 'public.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)', 'execute')
     or not has_function_privilege('anon', 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)', 'execute') then
    raise exception 'anon lost execute on rpc_venues_ranked';
  end if;
end
$verify$;
