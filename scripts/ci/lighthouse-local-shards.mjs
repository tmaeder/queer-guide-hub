import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const BASE = 'http://127.0.0.1:4173';
export const ROUTES = [
  '/',
  '/events',
  '/venues',
  '/places',
  '/travel',
  '/news',
  '/marketplace',
  '/trips/discover',
  '/submit',
  '/cities',
  '/hotels',
  '/personalities',
  '/help',
  '/pride',
];
export const SHARDS = {
  a: ['/', '/events', '/news', '/submit', '/help'],
  b: ['/venues', '/places', '/travel', '/marketplace', '/pride'],
  c: ['/trips/discover', '/cities', '/hotels', '/personalities'],
};
const excluded = new Set(['link-in-text-block', 'target-size']);
const hash = (content) => createHash('sha256').update(content).digest('hex');
const urlFor = (route) => new URL(route, BASE).href;

export function scoreReport(report, route) {
  if (!ROUTES.includes(route) || !report || report.runtimeError)
    throw new Error('Invalid Lighthouse report');
  const expected = urlFor(route);
  if (report.requestedUrl !== expected) throw new Error('Wrong Lighthouse requested URL');
  const finals = [report.finalDisplayedUrl, report.finalUrl].filter((value) => value != null);
  // /places and /trips/discover explicitly redirect to /travel in src/routes.tsx.
  // Require the displayed canonical destination; retain strict final URL checks for all routes.
  const isTravelAlias = route === '/places' || route === '/trips/discover';
  const expectedFinal = isTravelAlias ? urlFor('/travel') : expected;
  if (
    (isTravelAlias && report.finalDisplayedUrl !== expectedFinal) ||
    !finals.length ||
    finals.some((value) => value !== expectedFinal)
  )
    throw new Error('Wrong Lighthouse final URL');
  const refs = report.categories?.accessibility?.auditRefs;
  if (!Array.isArray(refs) || !refs.length)
    throw new Error('Missing accessibility audit references');
  const ids = new Set();
  let earned = 0;
  let total = 0;
  for (const ref of refs) {
    if (!ref || typeof ref.id !== 'string' || ids.has(ref.id))
      throw new Error('Invalid or duplicate audit reference');
    ids.add(ref.id);
    if (excluded.has(ref.id)) continue;
    if (typeof ref.weight !== 'number' || !Number.isFinite(ref.weight) || ref.weight < 0)
      throw new Error('Invalid audit weight');
    const audit = report.audits?.[ref.id];
    if (!audit || !Object.hasOwn(audit, 'score')) throw new Error('Missing audit score');
    if (audit.score === null) continue;
    if (
      typeof audit.score !== 'number' ||
      !Number.isFinite(audit.score) ||
      audit.score < 0 ||
      audit.score > 1
    )
      throw new Error('Invalid audit score');
    total += ref.weight;
    earned += ref.weight * audit.score;
  }
  if (!(total > 0) || !Number.isFinite(total) || !Number.isFinite(earned))
    throw new Error('Empty accessibility score denominator');
  return Math.round((earned / total) * 100);
}

export function lighthouseArguments(route, output) {
  if (!ROUTES.includes(route)) throw new Error('Unknown Lighthouse route');
  return [
    BASE + route,
    '--extra-headers={"X-QG-Synthetic":"a11y"}',
    '--only-categories=accessibility',
    '--output=json',
    '--output-path=' + output,
    '--chrome-flags=--no-sandbox --disable-gpu --disable-dev-shm-usage --disable-software-rasterizer --headless=new --window-size=1350,940',
    '--preset=desktop',
    '--max-wait-for-load=90000',
    '--quiet',
  ];
}

export async function runShard(shard, identity, options = {}) {
  const routes = SHARDS[shard];
  if (!routes || !identity?.snapshot || !/^[a-f0-9]{40}$/.test(identity.sha ?? ''))
    throw new Error('Missing shard or immutable run identity');
  const outDir = options.outDir ?? 'lh';
  const run = options.run ?? ((args) => spawnSync('lighthouse', args, { stdio: 'inherit' }).status);
  const sleep = options.sleep ?? delay;
  mkdirSync(outDir, { recursive: true });
  const results = [];
  const failures = [];
  for (const route of routes) {
    const slug = route === '/' ? 'home' : route.slice(1).replaceAll('/', '_');
    const path = outDir + '/' + slug + '.json';
    try {
      let successful = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        rmSync(path, { force: true });
        if (run(lighthouseArguments(route, path)) === 0) {
          successful = true;
          break;
        }
        if (attempt < 3) await sleep(5000);
      }
      if (!successful) throw new Error('Lighthouse failed after 3 attempts');
      const raw = readFileSync(path);
      const report = JSON.parse(raw.toString('utf8'));
      const score = scoreReport(report, route);
      if (score < 95) throw new Error('Lighthouse accessibility score ' + score + ' < 95');
      results.push({ route, score, digest: hash(raw) });
      console.log(
        'Lighthouse a11y (excl. link-in-text-block, target-size) for ' + route + ': ' + score,
      );
    } catch (err) {
      failures.push(route + ': ' + err.message);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
  return { shard, sha: identity.sha, snapshot: identity.snapshot, results };
}

export function verifyRoute(route, context) {
  if (!ROUTES.includes(route) || context.changes !== 'success')
    throw new Error('Missing route or failed change detection');
  if (context.relevant === 'false') return { skipped: true };
  if (
    context.relevant !== 'true' ||
    context.build !== 'success' ||
    !context.snapshot ||
    !/^[a-f0-9]{40}$/.test(context.sha ?? '')
  )
    throw new Error('Missing successful relevant build or identity');
  const shard = Object.keys(SHARDS).find((key) => SHARDS[key].includes(route));
  const slot = context.shards?.[shard];
  if (!slot || slot.result !== 'success') throw new Error('Lighthouse shard did not succeed');
  const manifest = JSON.parse(slot.manifest ?? '');
  if (
    !manifest ||
    manifest.shard !== shard ||
    manifest.sha !== context.sha ||
    manifest.snapshot !== context.snapshot ||
    !Array.isArray(manifest.results)
  )
    throw new Error('Stale or mismatched Lighthouse shard manifest');
  const expected = SHARDS[shard];
  const seen = new Set();
  if (manifest.results.length !== expected.length)
    throw new Error('Incomplete Lighthouse shard result');
  for (const result of manifest.results) {
    if (
      !result ||
      !expected.includes(result.route) ||
      seen.has(result.route) ||
      !Number.isInteger(result.score) ||
      result.score < 95 ||
      result.score > 100 ||
      typeof result.digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(result.digest)
    )
      throw new Error('Invalid Lighthouse route result');
    seen.add(result.route);
  }
  if (seen.size !== expected.length) throw new Error('Incomplete Lighthouse route identity');
  return { route, score: manifest.results.find((result) => result.route === route).score };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, target] = process.argv.slice(2);
  if (command === 'scan') {
    const manifest = await runShard(target, {
      sha: process.env.GITHUB_SHA,
      snapshot: process.env.SNAPSHOT,
    });
    if (!process.env.GITHUB_OUTPUT) throw new Error('Missing runner output');
    appendFileSync(process.env.GITHUB_OUTPUT, 'manifest=' + JSON.stringify(manifest) + '\n');
  } else if (command === 'report') {
    const context = {
      relevant: process.env.RELEVANT,
      changes: process.env.CHANGES_RESULT,
      build: process.env.BUILD_RESULT,
      sha: process.env.GITHUB_SHA,
      snapshot: process.env.SNAPSHOT,
      shards: Object.fromEntries(
        Object.keys(SHARDS).map((key) => [
          key,
          {
            result: process.env['SHARD_' + key.toUpperCase() + '_RESULT'],
            manifest: process.env['SHARD_' + key.toUpperCase() + '_MANIFEST'],
          },
        ]),
      ),
    };
    console.log(JSON.stringify(verifyRoute(target, context)));
  } else {
    throw new Error('Unknown Lighthouse mode');
  }
}
