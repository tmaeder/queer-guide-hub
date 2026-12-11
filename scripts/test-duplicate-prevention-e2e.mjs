// Creates disposable admin and removes account plus owned R2 assets through normal erasure flow.
// Requires Supabase management token or macOS Supabase CLI keychain entry. Never logs credentials.
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
const cwd = process.cwd();
const out = process.env.E2E_DEDUP_OUTPUT_DIR || `${cwd}/test-results/duplicate-prevention`;
mkdirSync(out, { recursive: true });
const project = 'xqeacpakadqfxjxjcewc',
  url = `https://${project}.supabase.co`;
const raw =
  process.env.SUPABASE_ACCESS_TOKEN ||
  execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
const management = raw.startsWith('go-keyring-base64:')
  ? Buffer.from(raw.slice(18), 'base64').toString()
  : raw;
if (!management) throw Error('Management token unavailable');
async function http(target, options) {
  const r = await fetch(target, { ...options, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw Error(`Request failed: HTTP ${r.status} (${new URL(target).pathname})`);
  return r.status === 204 ? null : r.json();
}
const keys = await http(`https://api.supabase.com/v1/projects/${project}/api-keys`, {
  headers: { Authorization: `Bearer ${management}` },
});
const anon = keys.find((x) => x.name === 'anon')?.api_key;
const service = keys.find((x) => x.name === 'service_role')?.api_key;
if (!anon || !service) throw Error('Required API keys unavailable');
const adminHeaders = {
  apikey: service,
  Authorization: `Bearer ${service}`,
  'Content-Type': 'application/json',
};
let userId;
let session;
let email;
const stateFile = `${out}/admin-session.json`;
const fixtureIds = Array.from({ length: 2 }, () => randomUUID());
try {
  const password = randomBytes(32).toString('base64url');
  email = `duplicate-e2e-${randomUUID()}@example.invalid`;
  const user = await http(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: { roles: ['admin'], role: 'admin' },
      user_metadata: { e2e_fixture: true },
    }),
  });
  userId = user.id;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(userId ?? ''))
    throw Error('Test user missing ID');
  await http(`https://api.supabase.com/v1/projects/${project}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${management}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `insert into public.user_roles(user_id,role) values('${userId}','admin') on conflict do nothing;`,
    }),
  });
  session = await http(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  session.expires_at = Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
  writeFileSync(
    stateFile,
    JSON.stringify({
      cookies: [],
      origins: [
        {
          origin: 'https://queer.guide',
          localStorage: [{ name: `sb-${project}-auth-token`, value: JSON.stringify(session) }],
        },
      ],
    }),
    { mode: 0o600 },
  );
  const childEnvironment = { ...process.env };
  delete childEnvironment.SUPABASE_ACCESS_TOKEN;
  delete childEnvironment.SUPABASE_SERVICE_ROLE_KEY;
  delete childEnvironment.SUPABASE_DB_PASSWORD;
  const run = spawnSync(
    'npx',
    [
      'playwright',
      'test',
      '--config=playwright.dedup.config.ts',
      '--project=chromium',
      '--workers=1',
      '--reporter=line,json',
      ...process.argv.slice(2),
    ],
    {
      cwd,
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...childEnvironment,
        VITE_SUPABASE_URL: url,
        VITE_SUPABASE_ANON_KEY: anon,
        E2E_STORAGE_STATE: stateFile,
        E2E_DEDUP_OUTPUT_DIR: out,
        E2E_CHROME_CHANNEL: process.env.E2E_CHROME_CHANNEL || (!process.env.CI ? 'chrome' : ''),
        E2E_FIXTURE_IDS: JSON.stringify(fixtureIds),
        PLAYWRIGHT_JSON_OUTPUT_FILE: `${out}/results.json`,
      },
    },
  );
  process.exitCode = run.status ?? 1;
} finally {
  const cleanupResults = await Promise.allSettled(
    ['venues', 'events'].map((table, i) =>
      http(`${url}/rest/v1/${table}?id=eq.${fixtureIds[i]}&data_source=eq.duplicate-e2e-probe`, {
        method: 'DELETE',
        headers: adminHeaders,
      }),
    ),
  );
  let userRemoved = !userId;
  try {
    if (userId) {
      if (session?.access_token) {
        const profiles = await http(
          `${url}/rest/v1/profiles?select=username&user_id=eq.${userId}`,
          { headers: adminHeaders },
        );
        await http(`${url}/functions/v1/delete-account`, {
          method: 'POST',
          headers: {
            apikey: anon,
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
            Origin: 'https://queer.guide',
          },
          body: JSON.stringify({ confirmation: profiles[0]?.username || email }),
        });
      } else {
        await http(`${url}/auth/v1/admin/users/${userId}`, {
          method: 'DELETE',
          headers: adminHeaders,
        });
      }
      const verification = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        headers: adminHeaders,
        signal: AbortSignal.timeout(30000),
      });
      userRemoved = verification.status === 404;
      if (!userRemoved) throw Error('Test account cleanup could not be verified');
    }
  } finally {
    rmSync(stateFile, { force: true });
    writeFileSync(
      `${out}/cleanup.json`,
      JSON.stringify({
        user_id: userId,
        temporary_user_removed: userRemoved,
        fixture_ids: fixtureIds,
        fixture_cleanup: cleanupResults.map((r) => r.status),
        session_removed: true,
      }),
    );
  }
  if (cleanupResults.some((r) => r.status === 'rejected'))
    throw Error('Fixture cleanup incomplete; see cleanup.json');
}
