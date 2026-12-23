-- city_trust_recompute: stop detoasting every city on every run, then drop
-- the SET prefix.
--
-- Step 1 of the function (the visibility re-check, run every 2 h over all
-- ~20.5k live cities) filtered on enrichment_status #>> '{disposition,state}'
-- for every row. enrichment_status is toasted, so that alone read ~65k
-- buffers; measured standalone the step took 37 s and returned 0 rows.
-- The disposition test now runs only on the candidates the other conditions
-- leave (10 on 2026-12-23), via a LATERAL primary-key lookup: 16.5 s,
-- same result. The other conditions are unchanged, byte for byte.
--
-- The cron command becomes the single statement
-- `SELECT public.run_city_trust_recompute();` so it can no longer stall
-- pg_cron's scheduler (libpq mode) the way a `SET ...; SELECT ...` can.
--
-- Patched in place from pg_get_functiondef; each anchor must match once.

do $patch$
declare
  v_src text;
  a1 constant text := E'  SELECT coalesce(array_agg(c.id), \'{}\'::uuid[]) INTO v_ids\n    FROM public.cities c\n    WHERE c.duplicate_of_id IS NULL\n      AND c.shell_status <> \'merged\'\n      AND coalesce(c.enrichment_status #>> \'{disposition,state}\', \'\') <> \'not_a_city\'\n      AND (\n        (c.shell_status = \'ghost\') = (';
  b1 constant text := E'  SELECT coalesce(array_agg(cand.id), \'{}\'::uuid[]) INTO v_ids\n    FROM (SELECT c.id\n    FROM public.cities c\n    WHERE c.duplicate_of_id IS NULL\n      AND c.shell_status <> \'merged\'\n      AND (\n        (c.shell_status = \'ghost\') = (';
  a2 constant text := E'                   LIMIT 5) t) < 5)\n      );\n  v_armed_n := cardinality(v_ids);';
  b2 constant text := E'                   LIMIT 5) t) < 5)\n      )\n    OFFSET 0) cand\n    CROSS JOIN LATERAL (SELECT c2.enrichment_status #>> \'{disposition,state}\' AS disp\n                          FROM public.cities c2 WHERE c2.id = cand.id) d\n   WHERE coalesce(d.disp, \'\') <> \'not_a_city\';\n  v_armed_n := cardinality(v_ids);';
  n int;
begin
  -- functiondef-assert-ok: anchor counts must run on the same raw source that replace() patches below; stripping comments could make the count disagree with the rewrite.
  select pg_get_functiondef('public.run_city_trust_recompute(boolean)'::regprocedure) into v_src;
  if position('CROSS JOIN LATERAL (SELECT c2.enrichment_status' in v_src) > 0 then
    raise notice 'run_city_trust_recompute already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_city_trust_recompute: anchor 1 matched % times', n; end if;
  n := (length(v_src) - length(replace(v_src, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'run_city_trust_recompute: anchor 2 matched % times', n; end if;
  execute replace(replace(v_src, a1, b1), a2, b2);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_city_trust_recompute();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'city_trust_recompute'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'city_trust_recompute';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_city_trust_recompute();');
  end if;
end
$apply$;

do $verify$
declare v_src text;
begin
  select prosrc into v_src from pg_proc where oid = 'public.run_city_trust_recompute(boolean)'::regprocedure;
  if position('CROSS JOIN LATERAL (SELECT c2.enrichment_status' in v_src) = 0 then
    raise exception 'run_city_trust_recompute was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'city_trust_recompute' and command ~* '^\s*set\s') then
    raise exception 'city_trust_recompute is still SET-prefixed';
  end if;
end
$verify$;
