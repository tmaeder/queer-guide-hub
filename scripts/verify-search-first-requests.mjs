import { realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// No warm-up or retries. Cold PostgreSQL buffers are checked separately in the
// isolated fixture; production caches are deliberately never flushed here.
export const FIRST_REQUEST_CASES = [
  {
    path: '/search',
    body: { query: 'gay bar', session_id: 'smoke-test', debug: true, hitsPerPage: 3 },
    field: 'hits',
    deadline: 10000,
  },
  { path: '/autocomplete', body: { query: 'ber', limit: 5 }, field: 'suggestions', deadline: 5000 },
  { path: '/autocomplete', body: { query: 'am', limit: 5 }, field: 'suggestions', deadline: 5000 },
  { path: '/autocomplete', body: { query: 'lo', limit: 5 }, field: 'suggestions', deadline: 5000 },
  {
    path: '/autocomplete',
    body: { query: 'Ber', types: ['city'], limit: 5 },
    field: 'suggestions',
    deadline: 5000,
  },
  { path: '/search', body: { query: 'sauna', hitsPerPage: 3 }, field: 'hits', deadline: 10000 },
  {
    path: '/search',
    body: { query: 'bar Berlin', hitsPerPage: 3 },
    field: 'hits',
    deadline: 10000,
  },
  {
    path: '/search',
    body: { query: 'Amsterdam', groupBy: 'type', perType: 3 },
    field: 'groups',
    deadline: 10000,
  },
];

export async function verifyFirstRequests(baseUrl, request = fetch, cases = FIRST_REQUEST_CASES) {
  const results = [];
  for (const sample of cases) {
    const start = performance.now();
    const result = { path: sample.path, query: sample.body.query };
    try {
      const response = await request(new URL(sample.path, baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'QueerGuideReleaseSmoke/1.0' },
        body: JSON.stringify(sample.body),
        signal: AbortSignal.timeout(sample.deadline),
      });
      result.status = response.status;
      const body = await response.json();
      if (response.status !== 200) throw new Error(body.code ?? `HTTP ${response.status}`);
      if (!Array.isArray(body[sample.field]) || body[sample.field].length === 0)
        throw new Error(`Missing nonempty ${sample.field}`);
      if (
        sample.body.types &&
        body[sample.field].some((item) => !sample.body.types.includes(item.type))
      )
        throw new Error('Scoped autocomplete returned another content type');
      result.count = body[sample.field].length;
      result.passed = true;
    } catch (error) {
      result.passed = false;
      result.error = error instanceof Error ? error.message : String(error);
    }
    result.ms = Math.round(performance.now() - start);
    results.push(result);
  }
  return {
    checkedAt: new Date().toISOString(),
    baseUrl,
    retries: 0,
    results,
    passed: results.every((result) => result.passed),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const report = await verifyFirstRequests(process.env.SEARCH_URL ?? 'https://search.queer.guide');
  if (process.env.SEARCH_VERIFICATION_REPORT)
    writeFileSync(process.env.SEARCH_VERIFICATION_REPORT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
