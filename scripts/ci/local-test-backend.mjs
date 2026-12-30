// CI-only endpoint and credential preflight. No network or secret logging.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PRODUCTION_ENV = [
  'PROD_DB_URL',
  'SUPABASE_DB_URL',
  'PROD_ADMIN_EMAIL',
  'PROD_ADMIN_PASSWORD',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'TRIP_E2E_PRODUCTION',
];
const LIBPQ_ENV = [
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
];
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const LOCAL_SEARCH = 'http://127.0.0.1:4175';
export const LOCAL_ASSISTANT = 'http://127.0.0.1:4176';
export const LOCAL_API = 'http://127.0.0.1:54321';

function fail(message) {
  throw new Error(message);
}
export function rejectRemoteEnvironment(env) {
  if ([...PRODUCTION_ENV, ...LIBPQ_ENV].some((key) => Boolean(env[key])))
    fail('Local CI must not inherit production credentials or libpq connection overrides');
}
export function assertSnapshotInputs(env) {
  rejectRemoteEnvironment(env);
  if (
    [
      'DB_URL',
      'API_URL',
      'ANON_KEY',
      'SERVICE_ROLE_KEY',
      'JWT_SECRET',
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_ANON_KEY',
      'E2E_ADMIN_EMAIL',
      'E2E_ADMIN_PASSWORD',
    ].some((key) => Boolean(env[key]))
  )
    fail('Local CI preparation must start without inherited backend credentials');
  if (!env.KEY) fail('Missing encrypted DB snapshot key; local CI cannot fall back to production');
  if (!/^db-snapshot-v2-\d{4}-\d{2}-\d{2}-[a-f0-9]{64}(?:-\d+-\d+)?$/.test(env.HIT || ''))
    fail(
      'Missing compatible authorized snapshot cache; run the separate snapshot workflow on main',
    );
  if (env.REBUILD === 'true' || env.SNAPSHOT_CHANGED === 'true')
    fail(
      'Snapshot builder changed: synthetic round-trip verification required; production rebuild is forbidden',
    );
}
function url(value) {
  try {
    return new URL(value);
  } catch {
    fail('Local CI endpoint is missing or invalid');
  }
}
export function assertLocalApi(value) {
  const u = url(value);
  if (
    u.protocol !== 'http:' ||
    !LOOPBACK.has(u.hostname) ||
    u.port !== '54321' ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    fail('Local CI API must use the expected loopback port 54321');
}
export function assertLocalDatabase(value, port) {
  const u = url(value);
  if (
    !['postgres:', 'postgresql:'].includes(u.protocol) ||
    !LOOPBACK.has(u.hostname) ||
    !/^\d{1,5}$/.test(String(port)) ||
    Number(port) <= 1024 ||
    Number(port) > 65535 ||
    u.port !== String(port) ||
    u.pathname !== '/postgres' ||
    u.hash ||
    [...u.searchParams.keys()].some((k) => k !== 'sslmode')
  )
    fail('Local CI database must use its freshly selected loopback port');
}
function decodePart(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    fail('Local Supabase status returned an invalid token');
  }
}
export function assertLocalJwt(token, role, secret) {
  if (
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ||
    typeof secret !== 'string' ||
    secret.length < 32
  )
    fail('Local Supabase status must provide a signed local key');
  const [h, p, sig] = token.split('.');
  const header = decodePart(h),
    payload = decodePart(p);
  const actual = Buffer.from(sig, 'base64url');
  const expected = createHmac('sha256', secret)
    .update(h + '.' + p)
    .digest();
  if (
    header.alg !== 'HS256' ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected) ||
    payload.role !== role ||
    payload.iss !== 'supabase-demo' ||
    payload.ref !== undefined ||
    typeof payload.exp !== 'number' ||
    payload.exp <= Date.now() / 1000
  )
    fail('Local Supabase status key failed local provenance verification');
}
export function parseLocalStatus(text, port) {
  const found = {};
  const needed = new Set(['API_URL', 'DB_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'JWT_SECRET']);
  for (const line of text.split(/\r?\n/)) {
    const key = line.match(/^([A-Z_]+)=/)?.[1];
    if (!needed.has(key)) continue;
    const m = line.match(/^([A-Z_]+)="([^"\r\n\t]+)"$/);
    if (!m || found[key] !== undefined)
      fail('Local Supabase status field is malformed or duplicated');
    found[key] = m[2];
  }
  if ([...needed].some((key) => !found[key]))
    fail('Local Supabase status is missing required fields');
  assertLocalApi(found.API_URL);
  assertLocalDatabase(found.DB_URL, port);
  assertLocalJwt(found.ANON_KEY, 'anon', found.JWT_SECRET);
  assertLocalJwt(found.SERVICE_ROLE_KEY, 'service_role', found.JWT_SECRET);
  return [found.API_URL, found.DB_URL, found.ANON_KEY, found.SERVICE_ROLE_KEY];
}
export function assertLocalTestEnvironment(env, browser = false) {
  rejectRemoteEnvironment(env);
  assertLocalApi(env.VITE_SUPABASE_URL);
  assertLocalDatabase(env.E2E_TAXONOMY_DB_URL, env.QG_CI_LOCAL_DB_PORT);
  if (
    !env.VITE_SUPABASE_ANON_KEY ||
    !/^[a-f0-9]{64}$/.test(env.QG_CI_LOCAL_ANON_SHA256 || '') ||
    createHash('sha256').update(env.VITE_SUPABASE_ANON_KEY).digest('hex') !==
      env.QG_CI_LOCAL_ANON_SHA256 ||
    env.E2E_ADMIN_EMAIL !== 'ci-admin@example.test' ||
    !/^[a-f0-9]{32}$/.test(env.E2E_ADMIN_PASSWORD || '') ||
    env.VITE_SEARCH_PROXY_URL !== LOCAL_SEARCH ||
    env.VITE_ASSISTANT_URL !== LOCAL_ASSISTANT ||
    env.QG_CI_LOCAL_ONLY !== '1'
  )
    fail(
      'Local CI requires validated local backend credentials and explicit local worker endpoints',
    );
  if (browser && !env.E2E_BASE_URL && !env.BASE_URL) fail('Local browser base URL is required');
  if (env.E2E_BASE_URL && !/^http:\/\/(?:127\.0\.0\.1|localhost):417[34]$/.test(env.E2E_BASE_URL))
    fail('Local Playwright base URL is not loopback');
  if (env.BASE_URL && env.BASE_URL !== 'http://127.0.0.1:4173')
    fail('Local browser scan base URL is not loopback');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    switch (process.argv[2]) {
      case 'snapshot':
        assertSnapshotInputs(process.env);
        break;
      case 'status':
        process.stdout.write(parseLocalStatus(readFileSync(0, 'utf8'), process.argv[3]).join('\t'));
        break;
      case 'database':
        rejectRemoteEnvironment(process.env);
        assertLocalDatabase(process.env.DB_URL, process.env.LOCAL_DB_PORT);
        break;
      case 'test':
        assertLocalTestEnvironment(process.env);
        break;
      case 'browser':
        assertLocalTestEnvironment(process.env, true);
        break;
      default:
        fail('Unknown local CI preflight command');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
