import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const migrationDirectory = 'supabase/migrations';
const files = readdirSync(migrationDirectory).filter((name) => name.endsWith('.sql')).sort().reverse();
function definition(name) {
  for (const file of files) {
    const source = readFileSync(join(migrationDirectory, file), 'utf8');
    const match = new RegExp(`create or replace function public\\.${name}\\s*\\(`, 'i').exec(source);
    if (!match) continue;
    const text = source.slice(match.index);
    const delimiter = /\bas\s+(\$\w*\$)/i.exec(text);
    const end = text.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
    return text.slice(0, end + delimiter[1].length) + ';';
  }
  throw new Error('Missing real function definition: ' + name);
}

test('snapshot cron recovers from auto-pause, survives reconciliation and retains kill switch', () => {
  const pgBin = process.env.PG_BIN || (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb') ? '/opt/homebrew/opt/postgresql@17/bin' : '');
  const root = mkdtempSync('/tmp/qg-gate-snapshot-test-');
  const run = (name, args, input) => execFileSync(pgBin ? join(pgBin, name) : name, args,
    { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const sql = (input) => run('psql', ['-h', root, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], input).trim();
  let started = false;
  try {
    run('initdb', ['-D', join(root, 'data'), '-A', 'trust', '--no-locale']);
    run('pg_ctl', ['-D', join(root, 'data'), '-l', join(root, 'server.log'), '-o', `-k ${root} -c listen_addresses=''`, 'start']);
    started = true;
    // Only pg_cron's storage/extension API is substituted. Registry lifecycle,
    // command derivation and reconciliation execute their real SQL definitions.
    sql(`
      create schema cron;
      create table cron.job(jobid bigint generated always as identity primary key,
        jobname text unique, schedule text, command text, active boolean default true);
      create function cron.schedule(text,text,text) returns bigint language sql as $$
        insert into cron.job(jobname,schedule,command) values($1,$2,$3)
        on conflict(jobname) do update set schedule=$2,command=$3,active=true returning jobid $$;
      create function cron.unschedule(text) returns boolean language sql as $$
        with removed as(delete from cron.job where jobname=$1 returning 1) select exists(select 1 from removed) $$;
      create function cron.alter_job(bigint,schedule text default null,command text default null)
        returns void language sql as $$ update cron.job j set schedule=coalesce($2,j.schedule),command=coalesce($3,j.command) where jobid=$1 $$;
      create table admin_automations(slug text primary key,name text,description text,managed_by text,
        trigger jsonb,action jsonb,schedule text,enabled boolean,lifecycle_state text default 'active',
        consecutive_failures int default 0,consecutive_partials int default 0,last_run_status text,
        auto_pause_threshold int default 3);
      create table admin_automation_tracked_callers(fn_name text);
      create function refresh_gate_snapshots() returns jsonb language plpgsql as $$ begin
        if current_setting('statement_timeout')::interval < interval '120 seconds' then
          raise exception 'insufficient budget for measured aggregate workload';
        end if;
        return '{"refreshed":true}'::jsonb;
      end $$;
    `);
    for (const name of ['admin_automation_lifecycle_guard', 'admin_automation_effective_command', 'sync_automations_to_cron']) sql(definition(name));
    sql(`create trigger lifecycle before insert or update of enabled,last_run_status on admin_automations
      for each row execute function admin_automation_lifecycle_guard();
      insert into admin_automations(slug,enabled,lifecycle_state,consecutive_failures,last_run_status,action)
      values('gate_snapshots_refresh',false,'auto_paused',3,'auto_paused','{"type":"rpc","fn":"refresh_gate_snapshots"}'),
        ('unrelated',false,'paused',2,'error','{"type":"rpc","fn":"other"}');`);
    const migration = readFileSync(join(migrationDirectory, files.find((name) => name.endsWith('_restore_gate_snapshot_refresh.sql'))), 'utf8');
    sql(migration);
    assert.equal(sql(`select enabled and lifecycle_state='active' and consecutive_failures=0
      and auto_pause_threshold=3 and action->>'type'='cron' from admin_automations where slug='gate_snapshots_refresh'`), 't');
    const command = sql(`select command from cron.job where jobname='gate_snapshots_refresh'`);
    assert.throws(() => sql(`set statement_timeout='60s';select refresh_gate_snapshots();`), /insufficient budget/);
    assert.equal(sql(command), '{"refreshed": true}');
    sql(`delete from cron.job;select sync_automations_to_cron(true);`);
    assert.equal(sql(`select command from cron.job`), command, 'reconciler recreates missing job with full budget');
    sql(`update cron.job set command='select 1',schedule='0 * * * *';select sync_automations_to_cron(true);`);
    assert.equal(sql(`select command from cron.job`), command, 'registry repairs command drift');
    assert.equal(sql(`select schedule from cron.job`), '3-59/10 * * * *');
    sql(`update admin_automations set enabled=false where slug='gate_snapshots_refresh';select sync_automations_to_cron(true);`);
    assert.equal(sql(`select count(*) from cron.job`), '0', 'operator kill switch still works');
    sql(migration + migration);
    assert.equal(sql(`select count(*) from cron.job where active`), '1', 'repair is idempotent');
    assert.equal(sql(`select enabled=false and consecutive_failures=2 from admin_automations where slug='unrelated'`), 't');
    sql(`delete from admin_automations where slug='gate_snapshots_refresh';delete from cron.job;`);
    sql(migration);
    assert.equal(sql(`select count(*) from cron.job where active`), '1', 'fresh isolated CI snapshots can apply migration');
  } finally {
    if (started) run('pg_ctl', ['-D', join(root, 'data'), '-m', 'immediate', 'stop']);
    rmSync(root, { recursive: true, force: true });
  }
});
