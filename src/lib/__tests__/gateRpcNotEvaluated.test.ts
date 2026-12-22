import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  callRpc,
  notEvaluated,
  notEvaluatedMessage,
  retryDelaysFor,
  retryWhileNotEvaluated,
  stallReason,
  isSchemaCacheReload,
  NO_RESPONSE,
  DEFAULT_RETRY_DELAYS_MS,
  SCHEMA_RELOAD_RETRY_DELAYS_MS,
} from '../../../scripts/lib/gate-rpc.mjs';

/**
 * Behavioural, not source-text. A source assertion cannot tell a live guard
 * from a dead one — the rule this repo has recorded repeatedly — and the whole
 * defect being fixed here is a branch that was present in the file and
 * structurally unreachable at run time.
 *
 * The condition: a gate script has three outcomes and only two are about the
 * gate — passed, breached, or NEVER EVALUATED. `fetch` THROWS on a transport
 * stall rather than returning a response, so a retry gated on reading `57014`
 * out of a response body can never see it. Measured 2026-10-14 on #4404's head:
 * two different gate scripts in two different jobs both died at exactly five
 * minutes (undici's headers timeout) on their first RPC call, four seconds
 * apart, on a documentation-only diff.
 */
describe('scripts/lib/gate-rpc.mjs', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  const res = (init: {
    ok: boolean;
    status: number;
    text?: () => Promise<string>;
    json?: () => Promise<unknown>;
  }) => init as unknown as Response;

  it('does not throw when fetch throws, and reports no HTTP response', async () => {
    const err = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'UND_ERR_HEADERS_TIMEOUT' },
    });
    globalThis.fetch = vi.fn().mockRejectedValue(err);

    const r = await callRpc('https://example.invalid/rest/v1/rpc/x', { method: 'POST' });

    expect(r.ok).toBe(false);
    expect(r.status).toBe(NO_RESPONSE);
    // The cause has to survive into the log, or the run says "it failed" and
    // names nothing — the #4275 lesson, one layer lower.
    expect(r.body).toContain('UND_ERR_HEADERS_TIMEOUT');
    expect(r.data).toBeNull();
  });

  it('classifies a fetch throw as NOT EVALUATED — the branch that was unreachable', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(true);
    expect(stallReason(r)).toBe('no HTTP response (transport stall)');
  });

  it('still classifies a 57014 body as NOT EVALUATED', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: false,
        status: 500,
        text: async () => '{"code":"57014","message":"canceling statement"}',
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(true);
    expect(stallReason(r)).toBe('Postgres statement_timeout (57014)');
  });

  it('classifies a 503 PGRST002 as NOT EVALUATED', async () => {
    // Measured 2026-10-17: PostgREST answers this when it cannot reach
    // Postgres at all, so it never loaded the schema to route the call, let
    // alone ran the gate. Before this arm existed it failed `No API-role
    // writes on SECURITY DEFINER views` on #4470 during a saturation stall —
    // reporting a security gate that never ran as a security FAILURE.
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: false,
        status: 503,
        text: async () =>
          '{"code":"PGRST002","message":"Could not query the database for the schema cache. Retrying."}',
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(true);
    expect(stallReason(r)).toBe('PostgREST schema cache reloading (PGRST002)');
  });

  it('does NOT widen to a bare 503 carrying some other body', async () => {
    // The arm matches the PGRST002 CODE, not the status. A 503 that is not
    // PostgREST declining to serve is the server answering, and retrying it is
    // how a genuine breach gets retried into silence.
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(res({ ok: false, status: 503, text: async () => 'upstream unavailable' }));
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(false);
    expect(stallReason(r)).toBeNull();
  });

  it('classifies a Cloudflare 522 as NOT EVALUATED', async () => {
    // Measured 2026-10-17: `release_gate_checks` came back
    //   HTTP 522: <!DOCTYPE html>…
    // during a saturation window (35 active backends). It matched NO other arm —
    // real status so not NO_RESPONSE, Cloudflare HTML so neither PGRST002 nor
    // 57014 — fell through to "the server answered", and hard-failed with no
    // retry on a PR whose diff could not affect it.
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: false,
        status: 522,
        text: async () =>
          '<!DOCTYPE html><html><head><title>522 Connection timed out</title></head></html>',
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(true);
    expect(stallReason(r)).toBe('Cloudflare could not reach the origin (HTTP 522)');
  });

  it('covers the whole Cloudflare origin range, and nothing either side of it', async () => {
    // 520-527 is safe precisely because PostgREST cannot produce it. 519 and 528
    // are not Cloudflare origin errors, so they must stay "the server answered".
    for (const status of [520, 521, 522, 523, 524, 525, 526, 527]) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(res({ ok: false, status, text: async () => 'cf html' }));
      const r = await callRpc('https://example.invalid/x', {});
      expect(notEvaluated(r), `HTTP ${status} must be a non-evaluation`).toBe(true);
    }
    for (const status of [519, 528]) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(res({ ok: false, status, text: async () => 'something else' }));
      const r = await callRpc('https://example.invalid/x', {});
      expect(notEvaluated(r), `HTTP ${status} must NOT be a non-evaluation`).toBe(false);
    }
  });

  it('does NOT widen to a bare 500, which is how 57014 itself arrives', async () => {
    // THE BOUND THAT MATTERS. A Postgres statement_timeout is delivered as HTTP
    // 500 with the code in the body, so "any 5xx is a non-evaluation" would
    // retry a genuine breach into silence. A 500 naming a real error is the
    // server answering.
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: false,
        status: 500,
        text: async () => '{"code":"P0001","message":"CRITICAL gate breached"}',
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(notEvaluated(r)).toBe(false);
    expect(stallReason(r)).toBeNull();
  });

  it('names the four non-evaluations APART, so a log says which happened', async () => {
    // They need different fixes — the network, the query, PostgREST's link to
    // Postgres, or the CDN's link to the origin — so collapsing them loses the
    // only actionable half.
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const transport = await callRpc('https://example.invalid/x', {});
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(res({ ok: false, status: 500, text: async () => '57014' }));
    const timeout = await callRpc('https://example.invalid/x', {});
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(res({ ok: false, status: 503, text: async () => 'PGRST002' }));
    const schema = await callRpc('https://example.invalid/x', {});
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(res({ ok: false, status: 522, text: async () => 'cf html' }));
    const cdn = await callRpc('https://example.invalid/x', {});
    const reasons = [
      stallReason(transport),
      stallReason(timeout),
      stallReason(schema),
      stallReason(cdn),
    ];
    expect(new Set(reasons).size, `reasons collapsed: ${reasons.join(' | ')}`).toBe(4);
  });

  it('does NOT treat a real server answer as a non-evaluation', async () => {
    // The narrowness is the point: retrying any failure would retry a genuine
    // CRITICAL gate breach into silence.
    for (const [status, text] of [
      [403, 'permission denied for function'],
      [404, '{"code":"PGRST202"}'],
      [500, '{"code":"42883","message":"function does not exist"}'],
    ] as const) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(res({ ok: false, status, text: async () => text }));
      const r = await callRpc('https://example.invalid/x', {});
      expect(notEvaluated(r), `HTTP ${status} must fail at once`).toBe(false);
      expect(stallReason(r)).toBeNull();
    }
  });

  it('a successful call is never a non-evaluation and carries parsed data', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: true,
        status: 200,
        json: async () => [{ gate: 'g', severity: 'critical', failing: 0 }],
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(r.ok).toBe(true);
    expect(notEvaluated(r)).toBe(false);
    expect(r.data).toEqual([{ gate: 'g', severity: 'critical', failing: 0 }]);
    expect(r.body).toBeNull();
  });

  it('a 2xx whose body will not parse is not evaluated, and does not claim to be a transport stall', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(r.ok).toBe(false);
    // Real status preserved, so the log does not misreport the network.
    expect(r.status).toBe(200);
    expect(r.body).toContain('did not parse as JSON');
    expect(r.body).not.toContain('before any HTTP response');
  });

  it('an unreadable error body keeps the status rather than losing both', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      res({
        ok: false,
        status: 502,
        text: async () => {
          throw new Error('aborted');
        },
      }),
    );
    const r = await callRpc('https://example.invalid/x', {});
    expect(r.status).toBe(502);
    expect(r.body).toContain('unreadable');
    expect(notEvaluated(r)).toBe(false);
  });

  it('notEvaluated is safe on a null/undefined result', () => {
    expect(notEvaluated(null)).toBe(false);
    expect(notEvaluated(undefined)).toBe(false);
  });
});

/**
 * Riding through a PostgREST schema-cache reload.
 *
 * Measured 2026-12-19 from production PostgREST logs: every reload (any DDL,
 * i.e. every migration applied to prod) took 38-52 s, and PostgREST answers
 * 503 PGRST002 for the whole window. Re-measured 2026-12-22: ~55 s per reload,
 * and up to ~180 s when one `db push` triggers several back to back. A single retry after 30 s lands INSIDE it,
 * which is how #6892 and #6904 went red that afternoon on diffs that could not
 * affect any gate.
 *
 * These drive the real helper with a fake `fetch` and a fake `sleep`, so the
 * schedule is asserted by what it DOES, not by how the source is spelled.
 */
describe('retryWhileNotEvaluated — schema-cache reload (PGRST002)', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  const PGRST002 =
    '{"code":"PGRST002","details":null,"hint":null,"message":"Could not query the database for the schema cache. Retrying."}';
  const reload = () =>
    ({ ok: false, status: 503, text: async () => PGRST002 }) as unknown as Response;
  const okRes = (data: unknown) =>
    ({ ok: true, status: 200, json: async () => data }) as unknown as Response;
  const answer = (status: number, text: string) =>
    ({ ok: false, status, text: async () => text }) as unknown as Response;

  /** Queue of responses; `undefined` past the end is a test bug, so it throws loudly. */
  function fetchQueue(...responses: Response[]) {
    const fn = vi.fn();
    for (const r of responses) fn.mockResolvedValueOnce(r);
    fn.mockRejectedValue(new Error('test bug: fetch called more times than responses queued'));
    return fn;
  }

  const run = (sleeps: number[]) =>
    retryWhileNotEvaluated(() => callRpc('https://example.invalid/rest/v1/rpc/g', {}), {
      label: 'g()',
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
      log: () => {},
    });

  it('is recognised as a schema-cache reload, and only with status 503', () => {
    expect(isSchemaCacheReload({ ok: false, status: 503, body: PGRST002, data: null })).toBe(true);
    // A body that merely QUOTES the code is not PostgREST declining to serve.
    expect(
      isSchemaCacheReload({ ok: false, status: 500, body: `wrapped: ${PGRST002}`, data: null }),
    ).toBe(false);
    expect(notEvaluated({ ok: false, status: 500, body: `wrapped: ${PGRST002}`, data: null })).toBe(
      false,
    );
  });

  it('PGRST002 then success → passes after the retry', async () => {
    globalThis.fetch = fetchQueue(reload(), okRes([{ gate: 'g', failing: 0 }]));
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.ok).toBe(true);
    expect(r.data).toEqual([{ gate: 'g', failing: 0 }]);
    // Stops as soon as one attempt evaluates: one wait, not the whole budget.
    expect(sleeps).toEqual([SCHEMA_RELOAD_RETRY_DELAYS_MS[0]]);
  });

  it('outlasts one reload: PGRST002 three times, then success', async () => {
    // The case the old single 30 s retry lost. One reload served PGRST002 for
    // ~50-60 s (measured 2026-12-22); three reload answers in a row are 45 s of
    // waiting, and the 4th attempt lands after it.
    globalThis.fetch = fetchQueue(reload(), reload(), reload(), okRes([]));
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.ok).toBe(true);
    expect(sleeps).toEqual(SCHEMA_RELOAD_RETRY_DELAYS_MS.slice(0, 3));
  });

  it('outlasts back-to-back reloads from one db push: PGRST002 five times, then success', async () => {
    // A push sends several reload messages and they run back to back: measured
    // windows of ~130, ~140 and ~180 s on 2026-12-22. A 90 s budget loses these.
    globalThis.fetch = fetchQueue(reload(), reload(), reload(), reload(), reload(), okRes([]));
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.ok).toBe(true);
    expect(sleeps).toEqual([...SCHEMA_RELOAD_RETRY_DELAYS_MS]);
  });

  it('the reload budget is long enough to cover the measured windows', () => {
    const total = SCHEMA_RELOAD_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
    // ~180 s was the longest back-to-back window measured on 2026-12-22. A
    // budget at or under it re-creates the defect; one far over it is a CI job
    // that hangs on a real outage (data-quality-gates runs three such scripts
    // inside a 15-minute job).
    expect(total).toBeGreaterThan(180_000);
    expect(total).toBeLessThanOrEqual(240_000);
    // Backoff, not one long sleep, so a short reload costs a short wait.
    expect(SCHEMA_RELOAD_RETRY_DELAYS_MS[0]).toBeLessThan(DEFAULT_RETRY_DELAYS_MS[0]);
  });

  it('PGRST002 forever → still NOT EVALUATED, never a pass, and the message names the cause', async () => {
    globalThis.fetch = fetchQueue(
      ...Array.from({ length: SCHEMA_RELOAD_RETRY_DELAYS_MS.length + 1 }, reload),
    );
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.ok).toBe(false);
    expect(notEvaluated(r)).toBe(true);
    expect(sleeps).toEqual([...SCHEMA_RELOAD_RETRY_DELAYS_MS]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(SCHEMA_RELOAD_RETRY_DELAYS_MS.length + 1);
    const msg = notEvaluatedMessage('g()', r);
    expect(msg).toContain('not evaluated: PostgREST schema cache reloading');
    // It must read as neither of the gate's own outcomes.
    expect(msg).toMatch(/neither passed nor found a breach/);
  });

  it('a 503 with a DIFFERENT code fails at once — no retry, no wait', async () => {
    globalThis.fetch = fetchQueue(
      answer(
        503,
        '{"code":"PGRST003","message":"Timed out acquiring connection from connection pool."}',
      ),
    );
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.status).toBe(503);
    expect(notEvaluated(r)).toBe(false);
    expect(sleeps).toEqual([]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('a real server answer (a breach-shaped 500) fails at once — no retry', async () => {
    globalThis.fetch = fetchQueue(
      answer(500, '{"code":"P0001","message":"CRITICAL gate breached"}'),
    );
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(r.ok).toBe(false);
    expect(notEvaluated(r)).toBe(false);
    expect(sleeps).toEqual([]);
  });

  it('every OTHER non-evaluation keeps exactly one 30 s retry', async () => {
    // A retry that quietly succeeds is how a function creeps toward its ceiling;
    // only the reload, whose length is known and unrelated to the gate's cost,
    // earns the longer budget.
    expect(DEFAULT_RETRY_DELAYS_MS).toEqual([30_000]);
    globalThis.fetch = fetchQueue(
      answer(500, '{"code":"57014","message":"canceling statement due to statement timeout"}'),
      answer(500, '{"code":"57014","message":"canceling statement due to statement timeout"}'),
    );
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(notEvaluated(r)).toBe(true);
    expect(sleeps).toEqual([30_000]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('the schedule follows the MOST RECENT cause: a reload that clears into a 57014 stops there', async () => {
    globalThis.fetch = fetchQueue(
      reload(),
      answer(500, '{"code":"57014"}'),
      okRes([]), // must NOT be reached: the 57014 budget (one retry) is already spent
    );
    const sleeps: number[] = [];
    const r = await run(sleeps);
    expect(stallReason(r)).toBe('Postgres statement_timeout (57014)');
    expect(sleeps).toEqual([SCHEMA_RELOAD_RETRY_DELAYS_MS[0]]);
  });

  it('retryDelaysFor returns nothing for a success or a real answer', () => {
    expect(retryDelaysFor({ ok: true, status: 200, body: null, data: [] })).toEqual([]);
    expect(retryDelaysFor({ ok: false, status: 403, body: 'denied', data: null })).toEqual([]);
    expect(retryDelaysFor({ ok: false, status: 503, body: PGRST002, data: null })).toBe(
      SCHEMA_RELOAD_RETRY_DELAYS_MS,
    );
  });
});
