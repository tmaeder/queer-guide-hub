import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export function latestFunctionDefinition(qualifiedName,beforeVersion = null) {
  const directory = 'supabase/migrations';
  const files = readdirSync(directory).filter((name) => name.endsWith('.sql') && (!beforeVersion || name.slice(0,14) < beforeVersion)).sort().reverse();
  const [schema, name] = qualifiedName.split('.');
  for (const file of files) {
    const source = readFileSync(join(directory, file), 'utf8');
    const match = new RegExp(`^\\s*create(?: or replace)? function "?${schema}"?\\."?${name}"?\\s*\\(`, 'im').exec(source);
    if (!match) continue;
    const text = source.slice(match.index);
    const delimiter = /\bas\s+(\$\w*\$)/i.exec(text);
    const end = text.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
    return text.slice(0, end + delimiter[1].length) + ';';
  }
  throw new Error('Missing function definition: ' + qualifiedName);
}

export function withIsolatedPostgres(check) {
  const pgBin = process.env.PG_BIN || (existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb') ? '/opt/homebrew/opt/postgresql@17/bin' : '');
  const root = mkdtempSync('/tmp/qg-cron-test-');
  const run = (name, args, input) => execFileSync(pgBin ? join(pgBin, name) : name, args,
    { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const sql = (input) => run('psql', ['-h', root, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt'], input).trim();
  let started = false;
  try {
    run('initdb', ['-D', join(root, 'data'), '-A', 'trust', '--no-locale']);
    run('pg_ctl', ['-D', join(root, 'data'), '-l', join(root, 'server.log'), '-o', `-k ${root} -c listen_addresses=''`, 'start']);
    started = true;
    return check(sql);
  } finally {
    if (started) run('pg_ctl', ['-D', join(root, 'data'), '-m', 'immediate', 'stop']);
    rmSync(root, { recursive: true, force: true });
  }
}
