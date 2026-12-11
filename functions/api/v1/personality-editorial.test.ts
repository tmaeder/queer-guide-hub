import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDGE_TTL_S, MAX_IDS, onRequestGet, parseEditorialQuery } from './personality-editorial';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ENV = { SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon-key' };

/** An in-memory stand-in for caches.default. */
class MemCache {
  store = new Map<string, Response>();
  async match(req: Request) {
    const r = this.store.get(req.url);
    return r ? r.clone() : undefined;
  }
  async put(req: Request, res: Response) {
    this.store.set(req.url, res);
  }
}

let cache: MemCache;
let waits: Promise<unknown>[];

function call(
  url: string,
  env: Record<string, string> = ENV,
  headers: Record<string, string> = {},
) {
  return onRequestGet({
    request: new Request(url, { headers }),
    env,
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  } as unknown as Parameters<typeof onRequestGet>[0]);
}

beforeEach(() => {
  cache = new MemCache();
  waits = [];
  vi.stubGlobal('caches', { default: cache });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseEditorialQuery', () => {
  it('sorts, dedupes and lowercases ids and reduces lang to its base', () => {
    const q = parseEditorialQuery(
      new URL(`https://q/x?ids=${B.toUpperCase()},${A},${A}&lang=pt-BR`),
    );
    expect(q).toEqual({ ids: [A, B], lang: 'pt' });
  });

  it('rejects empty, non-uuid, oversized and bad-language input', () => {
    expect(parseEditorialQuery(new URL('https://q/x?ids='))).toBeNull();
    expect(parseEditorialQuery(new URL('https://q/x?ids=1;drop'))).toBeNull();
    expect(parseEditorialQuery(new URL(`https://q/x?ids=${A}&lang=english`))).toBeNull();
    const many = Array.from(
      { length: MAX_IDS + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    ).join(',');
    expect(parseEditorialQuery(new URL(`https://q/x?ids=${many}`))).toBeNull();
  });
});

describe('GET /api/v1/personality-editorial', () => {
  it('calls the RPC with the anon key only, then serves the second request from the edge cache', async () => {
    const rows = [
      { personality_id: A, connection: null, details: null, sources: [], translations: {} },
    ];
    const fetchMock = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      expect(h.get('apikey')).toBe('anon-key');
      expect(h.get('authorization')).toBe('Bearer anon-key');
      expect(JSON.parse(String(init?.body))).toEqual({ p_ids: [A, B], p_lang: 'de' });
      return new Response(JSON.stringify(rows), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // A visitor's own token must never reach the upstream call.
    const first = await call(
      `https://queer.guide/api/v1/personality-editorial?ids=${B},${A}&lang=de`,
      ENV,
      {
        authorization: 'Bearer visitor-jwt',
      },
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe(`public, max-age=60, s-maxage=${EDGE_TTL_S}`);
    expect(await first.json()).toEqual(rows);
    await Promise.all(waits);

    // Same set, different order: one cache entry, no second upstream call.
    const second = await call(
      `https://queer.guide/api/v1/personality-editorial?ids=${A},${B}&lang=de`,
    );
    expect(await second.json()).toEqual(rows);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never caches a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('boom', { status: 500 })),
    );
    const res = await call(`https://queer.guide/api/v1/personality-editorial?ids=${A}&lang=en`);
    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(cache.store.size).toBe(0);
  });

  it('answers 400 on bad input and 503 when unconfigured, without calling upstream', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await call('https://queer.guide/api/v1/personality-editorial?ids=nope')).status).toBe(
      400,
    );
    expect(
      (await call(`https://queer.guide/api/v1/personality-editorial?ids=${A}`, {})).status,
    ).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
