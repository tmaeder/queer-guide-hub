import { execFileSync } from 'node:child_process';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const endpoint = (value: string | undefined, kind: string) => {
  try {
    return new URL(value || '');
  } catch {
    throw new Error(`Missing or invalid local snapshot ${kind} URL`);
  }
};

export function localSnapshotRequired(env = process.env): boolean {
  return (
    env.QG_CI_LOCAL_ONLY === '1' ||
    env.MODE === 'local' ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/.test(
      env.VITE_SUPABASE_URL || '',
    )
  );
}

// This helper has no application imports or module-time database access.
export function localSnapshotSqlEnvironment(env = process.env): NodeJS.ProcessEnv {
  const frontend = endpoint(env.E2E_BASE_URL, 'frontend');
  const api = endpoint(env.VITE_SUPABASE_URL, 'API');
  const database = endpoint(env.E2E_TAXONOMY_DB_URL, 'database');
  for (const url of [frontend, api]) {
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !loopbackHosts.has(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error('Native snapshot search requires loopback frontend and API URLs');
  }
  const sslModes = database.searchParams.getAll('sslmode');
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !loopbackHosts.has(database.hostname) ||
    database.pathname !== '/postgres' ||
    database.hash ||
    [...database.searchParams.keys()].some((key) => key !== 'sslmode') ||
    sslModes.length > 1 ||
    sslModes.some((mode) => !['disable', 'allow', 'prefer', 'require'].includes(mode)) ||
    !database.username ||
    !database.password ||
    !database.port ||
    Number(database.port) <= 1024 ||
    Number(database.port) > 65535 ||
    (env.QG_CI_LOCAL_ONLY === '1' && database.port !== env.QG_CI_LOCAL_DB_PORT)
  )
    throw new Error(
      'Native snapshot search requires an explicit loopback database without connection overrides',
    );
  if (!env.VITE_SUPABASE_ANON_KEY || !env.E2E_ADMIN_EMAIL || !env.E2E_ADMIN_PASSWORD)
    throw new Error('Native snapshot search requires explicit local API and admin credentials');

  // Deliberately do not inherit libpq variables or production credentials.
  // The fixed database name is not a libpq connection string.
  const host = database.hostname.replace(/^\[|\]$/g, '');
  const pgEnv: NodeJS.ProcessEnv = {
    PATH: env.PATH,
    PGHOST: host,
    PGHOSTADDR: host === 'localhost' ? '127.0.0.1' : host,
    PGPORT: database.port,
    PGDATABASE: 'postgres',
    PGUSER: decodeURIComponent(database.username),
    PGPASSWORD: decodeURIComponent(database.password),
    PGCONNECT_TIMEOUT: '5',
    PGSSLMODE: sslModes[0] || 'prefer',
  };
  return pgEnv;
}

export function runLocalSnapshotSql(statement: string, env = process.env): string {
  const pgEnv = localSnapshotSqlEnvironment(env);
  return execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    input: statement,
    encoding: 'utf8',
    timeout: 30_000,
    env: pgEnv,
  }).trim();
}
