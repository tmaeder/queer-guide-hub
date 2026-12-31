import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ROUTES,
  SHARDS,
  BASE,
  scoreReport,
  lighthouseArguments,
  runShard,
  verifyRoute,
} from './lighthouse-local-shards.mjs';

const identity = { sha: 'a'.repeat(40), snapshot: 'synthetic-exact-cache' };
const report = (route, score = 1) => ({
  requestedUrl: new URL(route, BASE).href,
  finalUrl: BASE + route,
  finalDisplayedUrl: BASE + (['/places', '/trips/discover'].includes(route) ? '/travel' : route),
  categories: {
    accessibility: {
      auditRefs: [
        { id: 'required-a', weight: 2 },
        { id: 'required-b', weight: 1 },
        { id: 'link-in-text-block', weight: 30 },
        { id: 'target-size', weight: 30 },
        { id: 'not-applicable', weight: 1 },
      ],
    },
  },
  audits: {
    'required-a': { score },
    'required-b': { score },
    'link-in-text-block': { score: 0 },
    'target-size': { score: 0 },
    'not-applicable': { score: null },
  },
});
const context = (shard = 'a') => ({
  relevant: 'true',
  changes: 'success',
  build: 'success',
  ...identity,
  shards: {
    [shard]: {
      result: 'success',
      manifest: JSON.stringify({
        shard,
        ...identity,
        results: SHARDS[shard].map((route) => ({ route, score: 95, digest: 'b'.repeat(64) })),
      }),
    },
  },
});
const outputArg = (args) =>
  args.find((s) => s.startsWith('--output-path=')).slice('--output-path='.length);
const pathArg = (args) => new URL(args[0]).pathname;
const localDir = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qg-lh-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

describe('exact Lighthouse route and score policy', () => {
  it('each of 13 original routes appears exactly once in 5/4/4', () => {
    assert.deepEqual(
      Object.values(SHARDS).map((s) => s.length),
      [5, 4, 4],
    );
    assert.deepEqual(Object.values(SHARDS).flat().sort(), [...ROUTES].sort());
    assert.equal(new Set(Object.values(SHARDS).flat()).size, 13);
  });
  it('keeps exact Lighthouse arguments and local synthetic header', () => {
    assert.deepEqual(lighthouseArguments('/events', 'fixture.json'), [
      BASE + '/events',
      '--extra-headers={"X-QG-Synthetic":"a11y"}',
      '--only-categories=accessibility',
      '--output=json',
      '--output-path=fixture.json',
      '--chrome-flags=--no-sandbox --disable-gpu --disable-dev-shm-usage --disable-software-rasterizer --headless=new --window-size=1350,940',
      '--preset=desktop',
      '--max-wait-for-load=90000',
      '--quiet',
    ]);
    assert.throws(() => lighthouseArguments('https://example.invalid/', 'x'), /Unknown/);
  });
  for (const route of ['/places', '/trips/discover']) {
    it('requires local travel redirect for ' + route, () => {
      const r = report(route);
      assert.equal(scoreReport(r, route), 100);
      assert.throws(() => scoreReport({ ...r, finalDisplayedUrl: BASE + route }, route));
      assert.throws(() => scoreReport({ ...r, finalUrl: BASE + '/travel' }, route));
      assert.throws(() => scoreReport({ ...r, finalDisplayedUrl: 'https://example.invalid/travel' }, route));
    });
  }
  it('preserves weighted rounding and only the two existing exclusions', () => {
    assert.equal(scoreReport(report('/', 0.945), '/'), 95);
    assert.equal(scoreReport(report('/', 0.944), '/'), 94);
    assert.equal(scoreReport(report('/'), '/'), 100);
    const r = report('/');
    r.audits['required-b'].score = 0;
    assert.equal(scoreReport(r, '/'), 67);
  });
  for (const [name, mutate] of [
    ['runtime error', (r) => (r.runtimeError = { code: 'NO_FCP' })],
    ['wrong request', (r) => (r.requestedUrl = BASE + '/events')],
    ['wrong final', (r) => (r.finalDisplayedUrl = BASE + '/events')],
    ['remote final', (r) => (r.finalDisplayedUrl = 'https://example.invalid/')],
    ['missing final', (r) => delete r.finalDisplayedUrl],
    ['empty refs', (r) => (r.categories.accessibility.auditRefs = [])],
    [
      'duplicate refs',
      (r) => r.categories.accessibility.auditRefs.push(r.categories.accessibility.auditRefs[0]),
    ],
    ['missing audit', (r) => delete r.audits['required-a']],
    ['invalid weight', (r) => (r.categories.accessibility.auditRefs[0].weight = -1)],
    ['invalid score', (r) => (r.audits['required-a'].score = 2)],
    [
      'zero denominator',
      (r) => {
        r.audits['required-a'].score = null;
        r.audits['required-b'].score = null;
      },
    ],
  ])
    it('rejects ' + name, () => {
      const r = report('/');
      mutate(r);
      assert.throws(() => scoreReport(r, '/'));
    });
});

describe('sequential shard runner', () => {
  it('runs all five routes and publishes complete exact manifest', async (t) => {
    const calls = [];
    const m = await runShard('a', identity, {
      outDir: localDir(t),
      run: (args) => {
        const route = pathArg(args);
        calls.push(route);
        writeFileSync(outputArg(args), JSON.stringify(report(route)));
        return 0;
      },
      sleep: async () => {},
    });
    assert.deepEqual(calls, SHARDS.a);
    assert.equal(m.results.length, 5);
    assert.deepEqual(
      m.results.map((r) => r.route),
      SHARDS.a,
    );
    assert.ok(m.results.every((r) => r.score === 100 && /^[a-f0-9]{64}$/.test(r.digest)));
  });
  it('retries transient failure exactly three attempts, with two 5-second delays', async (t) => {
    const delays = [];
    let attempts = 0;
    await runShard('b', identity, {
      outDir: localDir(t),
      run: (args) => {
        const route = pathArg(args);
        if (route === SHARDS.b[0] && ++attempts < 3) return 1;
        writeFileSync(outputArg(args), JSON.stringify(report(route)));
        return 0;
      },
      sleep: async (ms) => delays.push(ms),
    });
    assert.equal(attempts, 3);
    assert.deepEqual(delays, [5000, 5000]);
  });
  it('rejects stale output from a failed attempt followed by missing successful output', async (t) => {
    let attempts = 0;
    const called = [];
    await assert.rejects(
      runShard('c', identity, {
        outDir: localDir(t),
        run: (args) => {
          const route = pathArg(args);
          called.push(route);
          if (route === SHARDS.c[0]) {
            if (++attempts === 1) {
              writeFileSync(outputArg(args), JSON.stringify(report(route)));
              return 1;
            }
            return 0;
          }
          writeFileSync(outputArg(args), JSON.stringify(report(route)));
          return 0;
        },
        sleep: async () => {},
      }),
      /ENOENT/,
    );
    assert.deepEqual([...new Set(called)], SHARDS.c);
  });
  it('fails score below 95, does not retry score failure, still attempts remaining routes', async (t) => {
    const calls = [];
    await assert.rejects(
      runShard('a', identity, {
        outDir: localDir(t),
        run: (args) => {
          const route = pathArg(args);
          calls.push(route);
          writeFileSync(
            outputArg(args),
            JSON.stringify(report(route, route === SHARDS.a[0] ? 0.94 : 1)),
          );
          return 0;
        },
        sleep: async () => {},
      }),
      /94 < 95/,
    );
    assert.deepEqual(calls, SHARDS.a);
  });
  it('fails three unsuccessful attempts and still scans remaining routes', async (t) => {
    const calls = [];
    await assert.rejects(
      runShard('b', identity, {
        outDir: localDir(t),
        run: (args) => {
          const route = pathArg(args);
          calls.push(route);
          if (route === SHARDS.b[0]) return 1;
          writeFileSync(outputArg(args), JSON.stringify(report(route)));
          return 0;
        },
        sleep: async () => {},
      }),
      /failed after 3 attempts/,
    );
    assert.equal(calls.filter((x) => x === SHARDS.b[0]).length, 3);
    assert.deepEqual([...new Set(calls)], SHARDS.b);
  });
});

describe('individual route reporters', () => {
  it('preserves every route result and permits only explicit irrelevant skip', () => {
    for (const [shard, routes] of Object.entries(SHARDS))
      for (const route of routes)
        assert.deepEqual(verifyRoute(route, context(shard)), { route, score: 95 });
    assert.deepEqual(verifyRoute('/', { changes: 'success', relevant: 'false' }), {
      skipped: true,
    });
  });
  for (const [name, mutate] of [
    ['failed change detection', (c) => (c.changes = 'failure')],
    ['unknown relevance', (c) => (c.relevant = '')],
    ['failed build', (c) => (c.build = 'failure')],
    ['missing cache', (c) => (c.snapshot = '')],
    ['failed shard', (c) => (c.shards.a.result = 'failure')],
    ['cancelled shard', (c) => (c.shards.a.result = 'cancelled')],
    ['skipped shard', (c) => (c.shards.a.result = 'skipped')],
    ['missing manifest', (c) => (c.shards.a.manifest = '')],
    ['wrong commit', (c) => alter(c, (m) => (m.sha = 'c'.repeat(40)))],
    ['wrong snapshot', (c) => alter(c, (m) => (m.snapshot = 'other'))],
    ['wrong shard', (c) => alter(c, (m) => (m.shard = 'b'))],
    ['partial result', (c) => alter(c, (m) => m.results.pop())],
    ['duplicate result', (c) => alter(c, (m) => (m.results[1] = m.results[0]))],
    ['unexpected route', (c) => alter(c, (m) => (m.results[1].route = '/cities'))],
    ['failed score', (c) => alter(c, (m) => (m.results[1].score = 94))],
    ['invalid digest', (c) => alter(c, (m) => (m.results[1].digest = ''))],
  ])
    it('rejects ' + name, () => {
      const c = context();
      mutate(c);
      assert.throws(() => verifyRoute('/', c));
    });
});
function alter(c, change) {
  const m = JSON.parse(c.shards.a.manifest);
  change(m);
  c.shards.a.manifest = JSON.stringify(m);
}
