-- apply_enrichment must answer a changed RSS match at once.
--
-- 99991798481910 first raised SQLSTATE 40001 there. PostgREST repeats a 40001
-- call without a limit (see 99991798384136); PT409 is returned once as HTTP 409.
-- That file now says PT409 too. This repairs a database that already ran the
-- first version, and changes nothing anywhere else.

do $patch$
declare
  d text;
  fn regprocedure := to_regprocedure('public.apply_enrichment(uuid,uuid,text,jsonb,text,text,text,integer,jsonb)');
begin
  if fn is null then return; end if;
  d := pg_get_functiondef(fn);
  if d ~* 'errcode\s*=\s*''40001''' then
    execute regexp_replace(d, '(errcode\s*=\s*)''40001''', '\1''PT409''', 'gi');
  end if;
end
$patch$;
