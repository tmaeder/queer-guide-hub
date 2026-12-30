-- Local CI fixture only: the CLI schema dump excludes realtime/_realtime.
-- Restore EXACT existing source policy from 99991795368571, not a new grant.
-- This file is invoked only inside the previously validated fresh container.
begin;
set local search_path = pg_catalog;
do $local_inbox$
declare
  rel oid := to_regclass('realtime.messages');
  authenticated_oid oid := (select oid from pg_roles where rolname='authenticated');
  actual record;
  expected constant text := $predicate$((extension = 'broadcast'::text) AND (realtime.topic() = ('inbox:'::text || (( SELECT auth.uid() AS uid))::text)))$predicate$;
  proof_count integer;
begin
  if current_user <> 'supabase_admin' or current_database() <> 'postgres'
     or inet_server_addr() is distinct from '127.0.0.1'::inet
     or inet_server_port() is distinct from 5432
     or not exists (select from pg_roles where rolname=current_user and rolsuper)
     or not exists (select from pg_settings where name='cron.launch_active_jobs'
       and context='sighup' and vartype='bool' and setting='off')
     or to_regclass('pg_temp.qg_ci_local_cron_proof') is null then
    raise exception 'Local inbox policy requires the validated isolated container';
  end if;
  execute 'select count(*) from pg_temp.qg_ci_local_cron_proof where port between 1025 and 65535 and container_id ~ ''^[0-9a-f]{64}$''' into proof_count;
  if proof_count <> 1 then raise exception 'Invalid local inbox policy proof'; end if;
  if rel is null or authenticated_oid is null
     or not exists (select from pg_class where oid=rel and relrowsecurity)
     or not has_schema_privilege('authenticated','realtime','USAGE')
     or not has_schema_privilege('authenticated','auth','USAGE')
     or not has_table_privilege('authenticated',rel,'SELECT')
     or not has_function_privilege('authenticated','realtime.topic()','EXECUTE')
     or not has_function_privilege('authenticated','auth.uid()','EXECUTE') then
    raise exception 'Local realtime schema/RLS/base privileges do not match the existing contract';
  end if;
  if not exists (select from pg_policy where polrelid=rel and polname='inbox topic: owner receives') then
    -- Literal original migration policy; do not modify any other policies.
    create policy "inbox topic: owner receives"
      on realtime.messages
      for select
      to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and realtime.topic() = 'inbox:' || (select auth.uid())::text
      );
  end if;
  select polcmd, polpermissive, polroles, polwithcheck, pg_get_expr(polqual,polrelid) as predicate
    into strict actual from pg_policy where polrelid=rel and polname='inbox topic: owner receives';
  if actual.polcmd is distinct from 'r'::"char"
     or actual.polpermissive is distinct from true
     or actual.polroles is distinct from array[authenticated_oid]
     or actual.polwithcheck is not null
     or regexp_replace(actual.predicate,'\s+','','g') is distinct from regexp_replace(expected,'\s+','','g') then
    raise exception 'Unexpected local inbox policy definition';
  end if;
end
$local_inbox$;
commit;
