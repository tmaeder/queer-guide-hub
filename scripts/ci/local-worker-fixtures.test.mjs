import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEARCH_ORIGIN,
  ASSISTANT_ORIGIN,
  assertLocalWorkerEnvironment,
  createLocalWorkerFixture,
} from './local-worker-fixtures.mjs';
import {
  searchWorkerOrigin,
  matchesSearchWorker,
  isBehaviouralSearchBeacon,
} from '../../e2e/support/searchWorker.ts';

const env = {
  QG_CI_LOCAL_ONLY: '1',
  VITE_SEARCH_PROXY_URL: SEARCH_ORIGIN,
  VITE_ASSISTANT_URL: ASSISTANT_ORIGIN,
};

test('only the exact configured loopback endpoints enable local fixtures', () => {
  assert.doesNotThrow(() => assertLocalWorkerEnvironment(env));
  assert.equal(searchWorkerOrigin(env), SEARCH_ORIGIN);
  // An intentional non-local smoke retains its prior fixed worker origin.
  assert.equal(searchWorkerOrigin({}), 'https://search.queer.guide');
  assert.equal(matchesSearchWorker(SEARCH_ORIGIN + '/search', env), true);
  assert.equal(matchesSearchWorker('https://search.queer.guide/search', env), false);
  assert.equal(matchesSearchWorker('http://127.0.0.1:41750/search', env), false);
  assert.equal(isBehaviouralSearchBeacon(SEARCH_ORIGIN + '/track', env), true);
  assert.equal(isBehaviouralSearchBeacon(SEARCH_ORIGIN + '/search', env), false);
  assert.equal(isBehaviouralSearchBeacon('https://search.queer.guide/track', env), true);
  assert.equal(isBehaviouralSearchBeacon('http://127.0.0.1:4176/track', env), false);
  for (const value of [
    undefined,
    '',
    'https://search.queer.guide',
    'http://127.0.0.1.evil.test:4175',
    'http://localhost:4175',
    'http://127.0.0.1:4176',
    'http://127.0.0.1:4175/path',
    'http://127.0.0.1:4175?redirect=https://example.test',
  ]) {
    const bad = { ...env, VITE_SEARCH_PROXY_URL: value };
    assert.throws(() => assertLocalWorkerEnvironment(bad), /local-only/);
    assert.throws(() => searchWorkerOrigin(bad), /loopback/);
  }
  assert.throws(() =>
    assertLocalWorkerEnvironment({ ...env, VITE_ASSISTANT_URL: 'https://assistant.queer.guide' }),
  );
  assert.throws(() => assertLocalWorkerEnvironment({ ...env, QG_CI_LOCAL_ONLY: undefined }));
});

async function withFixture(kind, run) {
  const server = createLocalWorkerFixture(kind);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const origin = 'http://localhost:4173';
const track = {
  event_type: 'view',
  entity_type: 'city',
  entity_id: 'synthetic-city',
  session_id: 'synthetic-test',
  user_id: null,
  metadata: {},
};
const post = (body = track, from = origin) => ({
  method: 'POST',
  headers: { Origin: from, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('search fixture readiness and synthetic track positive control, with local CORS', async () => {
  await withFixture('search', async (base) => {
    const health = await fetch(base + '/healthz');
    assert.deepEqual(await health.json(), { fixture: 'search', local: true });
    const preflight = await fetch(base + '/track', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    const badPreflight = await fetch(base + '/track', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'x-unknown',
      },
    });
    assert.equal(badPreflight.status, 403);
    const response = await fetch(base + '/track', post());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
  });
});

test('rejects nonlocal and absent origins, malformed or oversized envelopes', async () => {
  await withFixture('search', async (base) => {
    assert.equal((await fetch(base + '/track', post(track, 'https://queer.guide'))).status, 403);
    assert.equal((await fetch(base + '/track', { method: 'POST', body: '{}' })).status, 403);
    assert.equal(
      (await fetch(base + '/track', post({ ...track, event_type: 'unknown' }))).status,
      400,
    );
    assert.equal((await fetch(base + '/track', post({ ...track, entity_id: '' }))).status, 400);
    assert.equal(
      (await fetch(base + '/track', post({ ...track, metadata: 'x'.repeat(17000) }))).status,
      413,
    );
  });
});

test('exact Berlin autocomplete returns a synthetic city; unrelated query/filter fails closed', async () => {
  await withFixture('search', async (base) => {
    const response = await fetch(base + '/autocomplete', post({ query: 'berlin', limit: 32 }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.suggestions.length, 1);
    assert.equal(result.suggestions[0].title, 'CI Berlin fixture');
    assert.equal(result.suggestions[0].type, 'city');
    assert.equal(
      (await fetch(base + '/autocomplete', post({ query: 'elsewhere', limit: 32 }))).status,
      503,
    );
    assert.equal(
      (await fetch(base + '/autocomplete', post({ query: 'berlin', limit: 32, types: ['venue'] })))
        .status,
      503,
    );
  });
});

test('unmocked search, registry, recommendations, feedback and assistant routes fail closed', async () => {
  await withFixture('search', async (base) => {
    for (const path of [
      '/',
      '/search',
      '/recommendations',
      '/autocomplete',
      '/feedback',
      '/go/registry',
      '/track?extra=1',
    ]) {
      assert.equal((await fetch(base + path, post())).status, 503, path);
    }
  });
  await withFixture('assistant', async (base) => {
    assert.deepEqual(await (await fetch(base + '/healthz')).json(), {
      fixture: 'assistant',
      local: true,
    });
    for (const path of ['/assistant', '/track']) {
      assert.equal((await fetch(base + path, post())).status, 503, path);
    }
  });
});
