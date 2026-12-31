import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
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
  finalDisplayedUrl: new URL(
    ['/places', '/trips/discover'].includes(route) ? '/travel' : route,
    BASE,
  ).href,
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
  it('each of 13 original routes and the direct /travel destination appear exactly once', () => {
    assert.deepEqual(
      Object.values(SHARDS).map((s) => s.length),
      [5, 5, 4],
    );
    assert.deepEqual(Object.values(SHARDS).flat().sort(), [...ROUTES].sort());
    assert.equal(new Set(Object.values(SHARDS).flat()).size, 14);
    assert.deepEqual(
      ROUTES.filter((r) => r !== '/travel'),
      [
        '/',
        '/events',
        '/venues',
        '/places',
        '/news',
        '/marketplace',
        '/trips/discover',
        '/submit',
        '/cities',
        '/hotels',
        '/personalities',
        '/help',
        '/pride',
      ],
    );
  });
  it('pins the exact existing product alias and direct destination', () => {
    const source = readFileSync(new URL('../../src/routes.tsx', import.meta.url), 'utf8');
    assert.match(source, /<Route path="places" element={<LocalizedRedirect to="\/travel" \/>} \/>/);
    assert.match(
      source,
      /<Route path="trips\/discover" element={<Navigate to="\/travel" replace \/>} \/>/,
    );
    assert.match(source, /<Route path="travel" element={<Travel \/>} \/>/);
    assert.equal(scoreReport(report('/places'), '/places'), 100);
    assert.equal(scoreReport(report('/trips/discover'), '/trips/discover'), 100);
    assert.equal(lighthouseArguments('/trips/discover', 'x')[0], BASE + '/trips/discover');
    assert.throws(() =>
      scoreReport(
        { ...report('/trips/discover'), finalDisplayedUrl: BASE + '/places' },
        '/trips/discover',
      ),
    );
    assert.throws(() =>
      scoreReport(
        { ...report('/trips/discover'), finalDisplayedUrl: BASE + '/travel?door=know' },
        '/trips/discover',
      ),
    );
    assert.throws(() =>
      scoreReport(
        { ...report('/trips/discover'), requestedUrl: BASE + '/travel' },
        '/trips/discover',
      ),
    );
    assert.throws(() =>
      scoreReport(
        { ...report('/trips/discover'), finalDisplayedUrl: undefined, finalUrl: BASE + '/travel' },
        '/trips/discover',
      ),
    );
    assert.throws(() =>
      scoreReport(
        { ...report('/trips/discover'), finalDisplayedUrl: 'https://example.invalid/travel' },
        '/trips/discover',
      ),
    );
    assert.equal(scoreReport(report('/travel'), '/travel'), 100);
    assert.equal(scoreReport(report('/places', 0.94), '/places'), 94);
    assert.equal(lighthouseArguments('/places', 'x')[0], BASE + '/places');
    assert.equal(lighthouseArguments('/travel', 'x')[0], BASE + '/travel');
    for (const final of [
      BASE + '/places',
      BASE + '/travel/',
      BASE + '/travel?door=know',
      BASE + '/travel#plan',
      BASE + '/venues',
      'https://example.invalid/travel',
    ]) {
      assert.throws(() =>
        scoreReport({ ...report('/places'), finalDisplayedUrl: final }, '/places'),
      );
    }
    assert.throws(() =>
      scoreReport({ ...report('/places'), requestedUrl: BASE + '/travel' }, '/places'),
    );
    assert.throws(() =>
      scoreReport(
        { ...report('/places'), finalDisplayedUrl: undefined, finalUrl: BASE + '/travel' },
        '/places',
      ),
    );
    assert.throws(() =>
      scoreReport({ ...report('/places'), finalUrl: BASE + '/places' }, '/places'),
    );
    assert.throws(() =>
      scoreReport({ ...report('/travel'), finalDisplayedUrl: BASE + '/places' }, '/travel'),
    );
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
  it('fails either travel alias or direct travel accessibility below 95', async (t) => {
    for (const [shard, failedRoute] of [
      ['b', '/places'],
      ['b', '/travel'],
      ['c', '/trips/discover'],
    ]) {
      const calls = [];
      await assert.rejects(
        runShard(shard, identity, {
          outDir: localDir(t),
          run: (args) => {
            const route = pathArg(args);
            calls.push(route);
            writeFileSync(
              outputArg(args),
              JSON.stringify(report(route, route === failedRoute ? 0.94 : 1)),
            );
            return 0;
          },
          sleep: async () => {},
        }),
        new RegExp(failedRoute + ': Lighthouse accessibility score 94 < 95'),
      );
      assert.deepEqual(calls, SHARDS[shard]);
    }
  });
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
