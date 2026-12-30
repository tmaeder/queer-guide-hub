import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import {
  assertLocalApi,
  assertLocalDatabase,
  assertLocalJwt,
  assertLocalTestEnvironment,
  assertSnapshotInputs,
  parseLocalStatus,
} from './local-test-backend.mjs';

const secret = 'synthetic-only-local-jwt-signing-fixture-0123456789';
const token = (role, overrides = {}, key = secret) => {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({
      iss: 'supabase-demo',
      role,
      exp: 4102444800,
      ...overrides,
    }),
  ).toString('base64url');
  return (
    h +
    '.' +
    p +
    '.' +
    createHmac('sha256', key)
      .update(h + '.' + p)
      .digest('base64url')
  );
};
const status = (overrides = {}) =>
  Object.entries({
    API_URL: 'http://127.0.0.1:54321',
    DB_URL: 'postgresql://postgres:synthetic@127.0.0.1:55490/postgres',
    ANON_KEY: token('anon'),
    SERVICE_ROLE_KEY: token('service_role'),
    JWT_SECRET: secret,
    ...overrides,
  })
    .map(([k, v]) => k + '="' + v + '"')
    .join('\n');
const cache = 'db-snapshot-v2-2026-12-30-' + 'a'.repeat(64);
test('requires an existing encrypted authorized snapshot cache and supports the nightly refresh suffix', () => {
  assert.doesNotThrow(() => assertSnapshotInputs({ KEY: 'synthetic', HIT: cache }));
  assert.doesNotThrow(() => assertSnapshotInputs({ KEY: 'synthetic', HIT: cache + '-123-1' }));
  for (const env of [
    { HIT: cache },
    { KEY: 'synthetic' },
    { KEY: 'synthetic', HIT: 'wrong' },
    { KEY: 'synthetic', HIT: cache, REBUILD: 'true' },
    { KEY: 'synthetic', HIT: cache, SNAPSHOT_CHANGED: 'true' },
  ])
    assert.throws(() => assertSnapshotInputs(env));
});
test('no production credentials or libpq remote overrides are accepted', () => {
  for (const key of [
    'PROD_DB_URL',
    'SUPABASE_DB_URL',
    'PROD_ADMIN_EMAIL',
    'PROD_ADMIN_PASSWORD',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_ACCESS_TOKEN',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'TRIP_E2E_PRODUCTION',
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
    'DB_URL',
    'API_URL',
    'ANON_KEY',
    'SERVICE_ROLE_KEY',
    'JWT_SECRET',
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'E2E_ADMIN_EMAIL',
    'E2E_ADMIN_PASSWORD',
  ])
    assert.throws(() =>
      assertSnapshotInputs({
        KEY: 'synthetic',
        HIT: cache,
        [key]: 'synthetic-forbidden',
      }),
    );
});
test('local status verifies exact loopback ports and returns only local connection fields', () => {
  const fields = parseLocalStatus(status(), 55490);
  assert.equal(fields.length, 4);
  assert.equal(fields[0], 'http://127.0.0.1:54321');
  for (const bad of [
    'https://example.invalid',
    'http://127.0.0.1:54322',
    'http://127.0.0.1:54321/path',
    'http://user@127.0.0.1:54321',
    'http://127.0.0.1:54321?bad=x',
  ])
    assert.throws(() => assertLocalApi(bad));
  for (const bad of [
    'postgresql://example.invalid:55490/postgres',
    'postgresql://127.0.0.1:54322/postgres',
    'postgresql://127.0.0.1:55490/other',
    'postgresql://127.0.0.1:55490/postgres?hostaddr=192.0.2.1',
    'postgresql://127.0.0.1:55490/postgres?service=remote',
  ])
    assert.throws(() => assertLocalDatabase(bad, 55490));
  assert.throws(() => parseLocalStatus(status({ API_URL: 'https://example.invalid' }), 55490));
  assert.throws(() =>
    parseLocalStatus(status({ DB_URL: 'postgresql://127.0.0.1:54322/postgres' }), 55490),
  );
});
test('status parsing rejects duplicates, missing fields, malformed values and nonlocal tokens', () => {
  for (const bad of [
    status() + '\nANON_KEY="duplicate"',
    status().replace(/JWT_SECRET=.*$/, ''),
    status().replace('API_URL="', 'API_URL='),
    status({ ANON_KEY: token('service_role') }),
    status({ SERVICE_ROLE_KEY: token('service_role', { iss: 'supabase' }) }),
    status({
      SERVICE_ROLE_KEY: token('service_role', { ref: 'fake-project' }),
    }),
    status({ SERVICE_ROLE_KEY: token('service_role', { exp: 0 }) }),
    status({ SERVICE_ROLE_KEY: token('service_role', {}, secret + 'wrong') }),
  ])
    assert.throws(() => parseLocalStatus(bad, 55490));
  assert.doesNotThrow(() => assertLocalJwt(token('anon'), 'anon', secret));
});
test('browser execution requires verified local credentials, exact worker origins and local base URL', () => {
  const anon = token('anon');
  const env = {
    VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
    VITE_SUPABASE_ANON_KEY: anon,
    QG_CI_LOCAL_ANON_SHA256: createHash('sha256').update(anon).digest('hex'),
    E2E_TAXONOMY_DB_URL: 'postgresql://postgres:synthetic@127.0.0.1:55490/postgres',
    QG_CI_LOCAL_DB_PORT: '55490',
    E2E_ADMIN_EMAIL: 'ci-admin@example.test',
    E2E_ADMIN_PASSWORD: 'a'.repeat(32),
    VITE_SEARCH_PROXY_URL: 'http://127.0.0.1:4175',
    VITE_ASSISTANT_URL: 'http://127.0.0.1:4176',
    QG_CI_LOCAL_ONLY: '1',
    E2E_BASE_URL: 'http://127.0.0.1:4173',
  };
  assert.doesNotThrow(() => assertLocalTestEnvironment(env, true));
  for (const change of [
    { VITE_SUPABASE_ANON_KEY: 'wrong' },
    { E2E_ADMIN_EMAIL: 'not-local@example.test' },
    { E2E_ADMIN_PASSWORD: '' },
    { VITE_SEARCH_PROXY_URL: 'https://example.invalid' },
    { VITE_ASSISTANT_URL: '' },
    { E2E_BASE_URL: 'https://example.invalid' },
    { E2E_BASE_URL: '' },
    { QG_CI_LOCAL_ONLY: '0' },
    { E2E_TAXONOMY_DB_URL: 'postgresql://example.invalid:55490/postgres' },
  ])
    assert.throws(() => assertLocalTestEnvironment({ ...env, ...change }, true));
});
