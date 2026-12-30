-- No writes. Check public/private RPC contracts after implementation isolation.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $verify$
DECLARE bad text;
BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef AND
    (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN
  RAISE EXCEPTION 'Client-callable public SECURITY DEFINER function reintroduced';
 END IF;
 SELECT string_agg(p.oid::regprocedure::text,', ') INTO bad
 FROM pg_proc p JOIN pg_namespace pn ON pn.oid=p.pronamespace
 JOIN pg_proc i ON i.proname=p.proname AND i.proargtypes=p.proargtypes
 JOIN pg_namespace ni ON ni.oid=i.pronamespace
 WHERE pn.nspname='public' AND ni.nspname='api_private' AND p.prosrc LIKE '%api_private.%'
 AND (p.prosecdef OR pg_get_function_arguments(p.oid) IS DISTINCT FROM pg_get_function_arguments(i.oid)
   OR pg_get_function_result(p.oid) IS DISTINCT FROM pg_get_function_result(i.oid)
   OR p.provolatile<>i.provolatile
   OR has_function_privilege('anon',p.oid,'EXECUTE')<>has_function_privilege('anon',i.oid,'EXECUTE')
   OR has_function_privilege('authenticated',p.oid,'EXECUTE')<>has_function_privilege('authenticated',i.oid,'EXECUTE'));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'RPC wrapper contract mismatch: %',bad; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE n.nspname='api_private' AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
  RAISE EXCEPTION 'Private implementation has PUBLIC EXECUTE';
 END IF;
END $verify$;
ROLLBACK;
