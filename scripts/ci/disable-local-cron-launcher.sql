-- Called only after strict loopback CLI status/port/credential validation,
-- before loading the snapshot or replaying any migration, in a disposable DB.
-- The validated fresh container uses its internal local superuser only; the
-- host-facing postgres login remains demoted and receives no new privileges.
-- Fail closed if pg_cron does not expose a reloadable launcher switch or an
-- unexpected active job already exists. Never use this file on production.
do $local_cron$
declare active_count integer;
begin
  if current_user <> 'supabase_admin' or current_database() <> 'postgres'
     or inet_server_addr() is distinct from '127.0.0.1'::inet
     or inet_server_port() is distinct from 5432
     or not exists (select from pg_roles where rolname=current_user and rolsuper) then
    raise exception 'Local cron launcher requires the container-local superuser';
  end if;
  if to_regclass('pg_temp.qg_ci_local_cron_proof') is null then
    raise exception 'Local cron launcher requires the validated CI session proof';
  end if;
  execute 'select count(*) from pg_temp.qg_ci_local_cron_proof where port between 1025 and 65535 and container_id ~ ''^[0-9a-f]{64}$''' into active_count;
  if active_count <> 1 then
    raise exception 'Invalid local cron launcher proof';
  end if;
  if not exists(select from pg_settings where name='cron.launch_active_jobs'
    and context='sighup' and vartype='bool') then
    raise exception 'Local pg_cron launcher switch unavailable';
  end if;
  if to_regclass('cron.job') is not null then
    execute 'select count(*) from cron.job where active' into active_count;
    if active_count <> 0 then
      raise exception 'Unexpected active cron jobs before local replay';
    end if;
  end if;
end
$local_cron$;
alter system set cron.launch_active_jobs='off';
select pg_reload_conf();
