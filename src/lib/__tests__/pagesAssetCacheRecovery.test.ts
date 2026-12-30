import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
const sw = read('public/sw.js');
const smoke = read('scripts/smoke-pages.sh');
const site = 'https://queer.guide';
const path = '/assets/js/command-6sVhd1UK.js';

function harness(responses: Response[]) {
  type FetchEventStub = {
    request: Request;
    respondWith: (response: Response | PromiseLike<Response>) => void;
  };
  const listeners = new Map<string, (event: FetchEventStub) => void>();
  const requests: Request[] = [];
  const cached: string[] = [];
  const location = new URL(site);
  runInNewContext(sw, {
    self: {
      location,
      addEventListener: (name: string, fn: (event: FetchEventStub) => void) =>
        listeners.set(name, fn),
      clients: { matchAll: async () => [] },
    },
    location,
    URL,
    Request,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (request: Request) => {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error('unexpected fetch');
      return response;
    },
    caches: {
      match: async () => undefined,
      open: async () => ({
        match: async () => undefined,
        put: async (request: Request) => cached.push(request.url),
      }),
    },
  });
  const respond = (request: Request) =>
    new Promise<Response>((resolve) => {
      const listener = listeners.get('fetch');
      if (!listener) throw new Error('missing fetch handler');
      listener({ request, respondWith: resolve });
    });
  return { respond, requests, cached };
}

const html = () =>
  new Response('<html>old shell</html>', { status: 200, headers: { 'content-type': 'text/html' } });
const js = () =>
  new Response('export default 7;', {
    status: 200,
    headers: { 'content-type': 'application/javascript' },
  });

it('recovers an edge-poisoned current chunk through exactly one alternate query key', async () => {
  const h = harness([html(), html(), js()]);
  const result = await h.respond(new Request(site + path));
  expect(await result.text()).toBe('export default 7;');
  expect(h.requests.map((r) => r.cache)).toEqual(['default', 'reload', 'no-store']);
  expect(h.requests[0].url).toBe(site + path);
  expect(h.requests[1].url).toBe(site + path);
  expect(new URL(h.requests[2].url).pathname).toBe(path);
  expect(new URL(h.requests[2].url).searchParams.has('__asset_recover')).toBe(true);
  expect(h.requests[2].redirect).toBe('error');
  expect(h.cached).toEqual([site + path]);
});

it('does not query-bypass authorization or repeatedly retry genuinely missing chunks', async () => {
  const denied = harness([new Response('denied', { status: 403 })]);
  expect((await denied.respond(new Request(site + path))).status).toBe(403);
  expect(denied.requests).toHaveLength(1);
  expect(denied.cached).toEqual([]);
  const missing = harness([html(), html(), html()]);
  expect((await missing.respond(new Request(site + path))).status).toBe(404);
  expect(missing.requests).toHaveLength(3);
  expect(missing.cached).toEqual([]);
});

it('derives the deployed entry from the module script, not another index-named chunk', () => {
  const fn = smoke.match(/module_entry_path\(\) \{[\s\S]*?\n\}/)?.[0];
  expect(fn).toBeTruthy();
  const html =
    '<link rel="modulepreload" href="/assets/js/index-BUsisVB6-92l7afvE.js"><script crossorigin type="module" src="/assets/js/index-DA8sUQam.js"></script>';
  expect(
    execFileSync('bash', ['-c', fn + '\nmodule_entry_path "$1"', '_', html], {
      encoding: 'utf8',
    }).trim(),
  ).toBe('/assets/js/index-DA8sUQam.js');
});

it('uses a nested Pages asset 404 with no root 404 or immutable compiled asset rule', () => {
  expect(read('public/assets/404.html')).toContain('Asset not found');
  expect(() => read('public/404.html')).toThrow();
  const block = read('public/_headers').match(/^\/assets\/\*\s*\n((?: +[^\n]+\n)*)/m)?.[1];
  expect(block).toContain('Cross-Origin-Resource-Policy: cross-origin');
  expect(block).not.toContain('immutable');
});

it('waits for the deployed homepage and keeps persistent mismatches visible', () => {
  const functions = smoke.match(
    /module_entry_path\(\) \{[\s\S]*?deployment_home\(\) \{[\s\S]*?\n\}/,
  )?.[0];
  expect(functions).toBeTruthy();
  const entry = (hash: string) =>
    '<script type="module" src="/assets/js/index-' + hash + '.js"></script>';
  const run = (switchAfter: number) =>
    execFileSync(
      'bash',
      [
        '-c',
        functions +
          `
      PREV_ASSET_LIST=previous
      DIST_DIR=.
      attempts=0
      sleep() { attempts=$((attempts+1)); }
      cat() { echo "$expectedHtml"; }
      curl() { if [ "$attempts" -ge "$after" ]; then echo "$expectedHtml"; else echo "$oldHtml"; fi; }
      deployment_home
    `,
        '_',
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          expectedHtml: entry('new'),
          oldHtml: entry('old'),
          after: String(switchAfter),
        },
      },
    );
  expect(run(2)).toBe(entry('new'));
  expect(run(10)).toBe(entry('old'));
});

it('checks both smoke suites against fresh build IDs and rejects persistent mismatches', () => {
  const workflow = read('.github/workflows/deploy-pages.yml');
  for (const suite of ['smoke', 'services']) {
    for (const phase of ['before', 'after']) {
      expect(workflow).toContain(`bash scripts/ci/verify-pages-build.sh ${suite} ${phase}`);
    }
  }
  const verify = (fresh: boolean) =>
    execFileSync(
      'bash',
      [
        '-c',
        `
      sleep() { :; }
      curl() {
        echo "$*" >&2
        case "$*" in
          *'?smoke=12-1-before-2') echo ${fresh ? 'new' : 'old'} ;;
          *) echo old ;;
        esac
      }
      source scripts/ci/verify-pages-build.sh smoke before
    `,
      ],
      {
        env: {
          E2E_BASE_URL: site,
          GITHUB_RUN_ID: '12',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_SHA: 'new',
        },
        stdio: 'pipe',
      },
    );
  expect(() => verify(true)).not.toThrow();
  expect(() => verify(false)).toThrow();
});
