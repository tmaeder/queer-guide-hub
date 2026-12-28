-- apply_enrichment reported a changed RSS review source as SQLSTATE 40001 (99991798481910).
-- PostgREST repeats a 40001 transaction without a limit, so the call never returns; see
-- 99991798384136. PT409 answers with HTTP 409 at once.
--
-- 99991798481910 is corrected in the repo too. This file repairs a database that already ran
-- the old text, and does nothing where the corrected one ran.
do $patch$
declare
  v_fn constant regprocedure :=
    'public.apply_enrichment(uuid,uuid,text,jsonb,text,text,text,integer,jsonb)'::regprocedure;
  v_pattern constant text := '(errcode\s*=\s*)''(40001|serialization_failure)''';
begin
  if (select prosrc from pg_proc where oid = v_fn) ~* v_pattern then
    execute regexp_replace(pg_get_functiondef(v_fn), v_pattern, '\1''PT409''', 'gi');
  end if;
  if (select prosrc from pg_proc where oid = v_fn) ~* v_pattern then
    raise exception 'apply_enrichment still reports a conflict as 40001';
  end if;
end $patch$;
