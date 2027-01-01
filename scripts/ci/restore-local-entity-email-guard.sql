-- Local CI fixture only. Restore the event trigger omitted by the schema dump
-- from the exact, already-applied 99991798713605 predecessor.
-- No migration execution, role, privilege, or function-body changes here.
begin;
set local search_path = pg_catalog;
do $local_email_guard$
declare
  fn oid := to_regprocedure('api_private.entity_email_grant_guard()');
  actual record;
  original_owner oid := (select oid from pg_roles where rolname='postgres');
  proof_count integer;
begin
  if current_user <> 'supabase_admin' or current_database() <> 'postgres'
     or inet_server_addr() is distinct from '127.0.0.1'::inet
     or inet_server_port() is distinct from 5432
     or not exists (select from pg_roles where rolname=current_user and rolsuper)
     or not exists (select from pg_settings where name='cron.launch_active_jobs'
       and context='sighup' and vartype='bool' and setting='off')
     or to_regclass('pg_temp.qg_ci_local_cron_proof') is null then
    raise exception 'Local email guard requires the validated isolated container';
  end if;
  execute 'select count(*) from pg_temp.qg_ci_local_cron_proof where port between 1025 and 65535 and container_id ~ ''^[0-9a-f]{64}$''' into proof_count;
  if proof_count <> 1 then raise exception 'Invalid local email guard proof'; end if;

  if fn is null or original_owner is null or not exists (
    select from pg_proc p join pg_language l on l.oid=p.prolang
    where p.oid=fn and p.proowner=original_owner and p.prorettype='event_trigger'::regtype
      and l.lanname='plpgsql' and not p.prosecdef
      and p.proconfig=array['search_path=""']
      and md5(p.prosrc)='535a20b0371fa003b79b31c485247a87'
  ) then
    raise exception 'Existing local entity email event trigger function does not match the original';
  end if;

  if not exists (select from pg_event_trigger where evtname='entity_email_grant_guard') then
    -- Supautils requires the original function owner to create its event trigger.
    -- Use the existing local postgres role for this exact DDL only; no grants,
    -- role attributes, ownership changes, or production access.
    set local role postgres;
    create event trigger entity_email_grant_guard
      on ddl_command_end
      when tag in ('ALTER TABLE', 'GRANT', 'REVOKE')
      execute function api_private.entity_email_grant_guard();
    reset role;
  end if;
  select evtevent, evtenabled, evttags, evtfoid, evtowner into strict actual
    from pg_event_trigger where evtname='entity_email_grant_guard';
  if actual.evtevent is distinct from 'ddl_command_end'
     or actual.evtenabled is distinct from 'O'::"char"
     or actual.evttags is distinct from array['ALTER TABLE', 'GRANT', 'REVOKE']
     or actual.evtfoid is distinct from fn
     or actual.evtowner is distinct from original_owner then
    raise exception 'Unexpected local entity email event trigger definition';
  end if;
end
$local_email_guard$;
commit;
