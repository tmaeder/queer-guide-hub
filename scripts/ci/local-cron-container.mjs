// The supported local Supabase image deliberately demotes the postgres login.
// Only its fresh CI-owned database container can apply this server setting.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PROJECT = 'xqeacpakadqfxjxjcewc';
const NAME = `supabase_db_${PROJECT}`;
const SOCKET = '/var/run/docker.sock';
const HOST = `unix://${SOCKET}`;
const LABEL = 'com.supabase.cli.project';
const COMPOSE = 'com.docker.compose.project';
const HEX = /^[0-9a-f]{64}$/;
const PORT = /^(?:[1-9][0-9]{3,4})$/;
const IMAGE =
  /^(?:(?:docker\.io\/|public\.ecr\.aws\/|ghcr\.io\/)?supabase\/postgres):(?:1[5678])\.[0-9]+\.[0-9]+(?:\.[0-9]+)?$/;

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

export function assertLocalRunner(env, socketIsLocal, config) {
  requireValue(
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted',
    'Cron isolation requires a disposable GitHub-hosted runner',
  );
  requireValue(
    ![
      'DOCKER_HOST',
      'DOCKER_CONTEXT',
      'DOCKER_CONFIG',
      'DOCKER_TLS_VERIFY',
      'DOCKER_CERT_PATH',
    ].some((key) => env[key] !== undefined),
    'Docker endpoint overrides are not allowed',
  );
  requireValue(socketIsLocal, 'Local Docker Unix socket unavailable');
  const projects = [...config.matchAll(/^project_id\s*=\s*"([^"]+)"\s*$/gm)];
  requireValue(projects.length === 1 && projects[0][1] === PROJECT, 'Unexpected local CLI project');
}

export function assertFresh(projectContainers, exactContainers, volumeNames, now) {
  requireValue(
    !projectContainers.trim() && !exactContainers.trim(),
    'Existing local project container',
  );
  requireValue(!volumeNames.split(/\r?\n/).includes(NAME), 'Existing local database volume');
  requireValue(Number.isSafeInteger(now) && now > 0, 'Invalid local creation clock');
  return String(now);
}

export function validateContainer(meta, id, port, started, now) {
  requireValue(
    HEX.test(id) && meta.id === id && meta.name === '/' + NAME,
    'Unexpected local database container',
  );
  requireValue(
    meta.project === PROJECT && meta.compose === PROJECT,
    'Unexpected local CLI project labels',
  );
  requireValue(
    IMAGE.test(meta.image) && meta.running === true && meta.health === 'healthy',
    'Unexpected local database image or health',
  );
  requireValue(
    PORT.test(port) && Number(port) >= 1025 && Number(port) <= 65535,
    'Invalid local database port',
  );
  const created = Date.parse(meta.created),
    before = Number(started);
  requireValue(
    Number.isSafeInteger(before) &&
      before > 0 &&
      before <= now &&
      now - before <= 6 * 60 * 60 * 1000 &&
      Number.isFinite(created) &&
      created >= before &&
      created <= now,
    'Local database container was not freshly created',
  );
  const published = meta.ports?.['5432/tcp'];
  requireValue(
    Array.isArray(published) &&
      published.length >= 1 &&
      published.length <= 2 &&
      published.every(
        (binding) =>
          binding.HostPort === port &&
          ['0.0.0.0', '::', '127.0.0.1', '::1'].includes(binding.HostIp),
      ),
    'Local database port does not match validated CLI status',
  );
  requireValue(
    Array.isArray(meta.mounts) &&
      meta.mounts.length === 1 &&
      meta.mounts[0].Type === 'volume' &&
      meta.mounts[0].Name === NAME &&
      meta.mounts[0].Destination === '/var/lib/postgresql/data',
    'Unexpected local database volume or host mount',
  );
  return id;
}

export function assertInboxPolicySource(source) {
  requireValue(
    createHash('sha256').update(source).digest('hex') ===
      'd0ec40aad490dfda97105ffec4f8f60b8ec2ac635ae12fde972e5de1e2b11927',
    'Original inbox policy migration bytes changed',
  );
}

export function assertEntityEmailGuardSource(source) {
  requireValue(
    createHash('sha256').update(source).digest('hex') ===
      'be9b24aea0a3ed0ebf7f00103bd4340a7a92284d9397700e2658f6f6b0b5b670',
    'Original entity email guard migration bytes changed',
  );
}

export function dockerArguments(args) {
  return ['--host', HOST, ...args];
}

export function psqlArguments(id) {
  requireValue(HEX.test(id), 'Invalid local database container id');
  // Container-local TCP requires no exported password. Never inherit libpq
  // environment variables or use a host/URL supplied by the caller.
  return [
    'exec',
    '-i',
    '--user',
    'postgres',
    id,
    'env',
    '-i',
    'PATH=/usr/local/bin:/usr/bin:/bin',
    'psql',
    '-X',
    '-w',
    '-qAt',
    '-h',
    '127.0.0.1',
    '-p',
    '5432',
    '-U',
    'supabase_admin',
    '-d',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-f',
    '-',
  ];
}

// Never print arbitrary Docker/Postgres stderr. Return only fixed diagnostic
// classifications from the local fixture and an optional numeric SQLSTATE.
export function localGuardFailure(stderr) {
  const raw = String(stderr ?? '');
  const codes = [
    'Local email guard requires the validated isolated container',
    'Invalid local email guard proof',
    'Existing local entity email event trigger function does not match the original',
    'Unexpected local entity email event trigger definition',
  ];
  const known = codes.find((code) => raw.includes(code));
  if (known) return 'Local email guard: ' + known;
  const state = raw.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/);
  return 'Local email guard operation failed' + (state ? ' (SQLSTATE ' + state[1] + ')' : '');
}

function docker(args, input, localGuard = false) {
  const outcome = spawnSync('docker', dockerArguments(args), {
    input,
    encoding: 'utf8',
    maxBuffer: 128 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  requireValue(
    outcome.status === 0,
    localGuard ? localGuardFailure(outcome.stderr) : 'Local Docker operation failed',
  );
  return outcome.stdout.trim();
}

function inspect(id) {
  // Restrict output to container identity and infrastructure metadata. Never
  // inspect Config.Env or print raw Docker output.
  const fields = [
    '.Id',
    '.Name',
    '.Created',
    '.Config.Image',
    '.State.Running',
    '.State.Health.Status',
    `index .Config.Labels "${LABEL}"`,
    `index .Config.Labels "${COMPOSE}"`,
    '.NetworkSettings.Ports',
    '.Mounts',
  ];
  const values = docker([
    'inspect',
    '--type',
    'container',
    '--format',
    fields.map((field) => `{{json (${field})}}`).join('\n'),
    id,
  ])
    .split('\n')
    .map(JSON.parse);
  const keys = [
    'id',
    'name',
    'created',
    'image',
    'running',
    'health',
    'project',
    'compose',
    'ports',
    'mounts',
  ];
  requireValue(values.length === keys.length, 'Invalid local Docker inspect metadata');
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
}

function ids() {
  return docker(['ps', '--all', '--quiet', '--no-trunc', '--filter', `name=^/${NAME}$`]);
}

function main() {
  let socketIsLocal = false;
  try {
    socketIsLocal = statSync(SOCKET).isSocket();
  } catch {
    /* fail closed */
  }
  assertLocalRunner(process.env, socketIsLocal, readFileSync('supabase/config.toml', 'utf8'));
  const [mode, port, started, expectedId] = process.argv.slice(2);
  if (mode === 'before-start' && !port && !started && !expectedId) {
    const now = Date.now();
    return console.log(
      assertFresh(
        docker(['ps', '--all', '--quiet', '--filter', `label=${LABEL}=${PROJECT}`]),
        ids(),
        docker(['volume', 'ls', '--quiet', '--filter', `name=${NAME}`]),
        now,
      ),
    );
  }
  requireValue(
    ((mode === 'disable' && !expectedId) ||
      (['verify', 'inbox-policy', 'entity-email-guard'].includes(mode) &&
        HEX.test(expectedId ?? ''))) &&
      port &&
      started,
    'Invalid local cron action',
  );
  const id = ids();
  requireValue(HEX.test(id), 'Expected exactly one fresh local database container');
  const now = Date.now();
  validateContainer(inspect(id), id, port, started, now);
  if (['verify', 'inbox-policy', 'entity-email-guard'].includes(mode)) {
    requireValue(id === expectedId, 'Local database container changed since isolation');
    const result = docker(
      psqlArguments(id),
      `select case when current_user='supabase_admin'
      and current_database()='postgres' and inet_server_addr()='127.0.0.1'::inet
      and inet_server_port()=5432 and exists (select from pg_roles where rolname=current_user and rolsuper)
      then current_setting('cron.launch_active_jobs',true) else 'invalid' end;\n`,
    );
    requireValue(result === 'off', 'Local cron launcher isolation not verified');
    if (mode === 'entity-email-guard') {
      const source = readFileSync(
        '/tmp/migrations/99991798713605_entity_email_column_lockdown.sql',
      );
      assertEntityEmailGuardSource(source);
      docker(
        [...psqlArguments(id).slice(0, -2), '-v', 'VERBOSITY=verbose', '-f', '-'],
        `create temp table qg_ci_local_cron_proof(port integer not null, container_id text not null);\ninsert into pg_temp.qg_ci_local_cron_proof values (${Number(port)},'${id}');\n` +
          readFileSync('scripts/ci/restore-local-entity-email-guard.sql', 'utf8'),
        true,
      );
    }
    if (mode === 'inbox-policy') {
      const source = readFileSync(
        '/tmp/migrations/99991795368571_inbox_counts_dm_dedupe_realtime.sql',
      );
      assertInboxPolicySource(source);
      docker(
        psqlArguments(id),
        `create temp table qg_ci_local_cron_proof(port integer not null, container_id text not null);\ninsert into pg_temp.qg_ci_local_cron_proof values (${Number(port)},'${id}');\n` +
          readFileSync('scripts/ci/restore-local-inbox-realtime-policy.sql', 'utf8'),
      );
    }
    return;
  }
  requireValue(now - Number(started) <= 30 * 60 * 1000, 'Local database startup took too long');
  const input =
    `create temp table qg_ci_local_cron_proof(port integer not null, container_id text not null);\ninsert into pg_temp.qg_ci_local_cron_proof values (${Number(port)},'${id}');\n` +
    readFileSync('scripts/ci/disable-local-cron-launcher.sql', 'utf8');
  docker(psqlArguments(id), input);
  console.log(id);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
