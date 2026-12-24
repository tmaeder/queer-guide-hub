-- Stale Jev review leases must not raise SQLSTATE 40001.
--
-- PostgREST retries a transaction that fails with 40001 (serialization
-- failure). get_jev_review_context raised 'Lease is stale' with 40001, so a
-- single review-automation request whose lease had expired kept PostgREST
-- re-running the same call inside one HTTP request. Measured 2026-12-24:
-- ~1,500 rolled-back transactions per second against ~12 commits, 8-14
-- backends busy on this one call at every sample, and the 2-core instance
-- so starved that a 2M-iteration plpgsql loop took 6.3 s and the public
-- glossary (get_category_tree, unified_tags) timed out at the 3 s anon limit.
--
-- A stale lease is not a transient conflict: retrying the same request
-- cannot succeed. 55000 (object_not_in_prerequisite_state) is not retried by
-- PostgREST. review-automation treats any error here as a retry result for
-- that case, so its behaviour is unchanged. The function bodies are patched,
-- not restated.

do $patch$
declare
  v_fn regprocedure;
  v_from text;
  v_src text;
begin
  for v_fn, v_from in values
    ('public.get_jev_review_context(uuid,uuid)'::regprocedure, $$raise exception 'Lease is stale' using errcode='40001'$$),
    ('api_private.jev_context(uuid,boolean)'::regprocedure, $$raise exception 'Case is no longer active' using errcode='40001'$$)
  loop
    v_src := pg_get_functiondef(v_fn);
    if position(replace(v_from, '40001', '55000') in v_src) > 0 then
      continue; -- already applied
    end if;
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'expected exactly one "%" in %', v_from, v_fn;
    end if;
    execute replace(v_src, v_from, replace(v_from, '40001', '55000'));
  end loop;
end
$patch$;

do $verify$
begin
  if exists (
    select 1 from pg_proc
    where oid in ('public.get_jev_review_context(uuid,uuid)'::regprocedure,
                  'api_private.jev_context(uuid,boolean)'::regprocedure)
      and prosrc like '%40001%'
  ) then
    raise exception 'Jev lease functions still raise 40001';
  end if;
end
$verify$;
