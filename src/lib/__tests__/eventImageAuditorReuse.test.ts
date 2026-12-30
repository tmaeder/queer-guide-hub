import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ModuleKind, transpileModule } from 'typescript';
import { describe, expect, it } from 'vitest';
import * as acceptance from '../../../supabase/functions/event-image-quality/accepted-reuse';

type Row = Record<string, unknown>;
const eventId = '00000000-0000-4000-8000-000000000001';
const imageUrl = 'https://example.org/archive.jpg';
const bytes = new TextEncoder().encode('reviewed archive artwork');
const contentHash = createHash('sha256').update(bytes).digest('hex');
const oldEvidence = { url: imageUrl, content_hash: contentHash, event_count: 10 };
const source = readFileSync(
  process.env.EVENT_IMAGE_AUDITOR_SOURCE_PATH ||
    resolve('supabase/functions/event-image-quality/index.ts'),
  'utf8',
);
const compiled = transpileModule(source, {
  compilerOptions: { module: ModuleKind.CommonJS },
}).outputText;

async function audit(options: { prior?: Row[]; passed?: boolean; fallbackError?: boolean } = {}) {
  const observations: Row[] = [];
  const inserted: Row[] = [];
  const queries: Array<{ table: string; filters: Array<[string, unknown]>; contains?: Row }> = [];
  const prior = options.prior ?? [
    {
      event_id: eventId,
      issue_code: 'IMAGE_CONTENT_REUSED',
      status: 'accepted',
      evidence_hash: 'legacy-count-dependent-hash',
      evidence: oldEvidence,
    },
  ];
  class Query {
    filters: Array<[string, unknown]> = [];
    containment?: Row;
    countOnly = false;
    maximum = 1000;
    action = 'select';
    constructor(readonly table: string) {}
    select(_fields: string, config?: { head?: boolean }) {
      this.countOnly = !!config?.head;
      return this;
    }
    eq(key: string, value: unknown) {
      if (key.startsWith('evidence->>'))
        this.containment = { ...this.containment, [key.slice('evidence->>'.length)]: value };
      else this.filters.push([key, value]);
      return this;
    }
    contains(_key: string, value: Row) {
      this.containment = value;
      return this;
    }
    limit(value: number) {
      this.maximum = value;
      return this;
    }
    not(_key: string, _operator: string, _value: string) {
      return this;
    }
    update(_value: Row) {
      this.action = 'update';
      return this;
    }
    upsert(value: Row) {
      observations.push(value);
      return Promise.resolve({ error: null });
    }
    insert(value: Row) {
      inserted.push(value);
      return Promise.resolve({ error: null });
    }
    async result(single: boolean) {
      queries.push({ table: this.table, filters: this.filters, contains: this.containment });
      if (this.containment && options.fallbackError)
        return { data: null, error: { message: 'database unavailable' } };
      if (this.countOnly) return { count: 245, error: null };
      if (this.action === 'update') return { data: null, error: null };
      const rows = prior
        .filter((row) => this.filters.every(([key, value]) => row[key] === value))
        .filter(
          (row) =>
            !this.containment ||
            Object.entries(this.containment).every(
              ([key, value]) => (row.evidence as Row)?.[key] === value,
            ),
        )
        .slice(0, this.maximum);
      return { data: single ? (rows[0] ?? null) : rows, error: null };
    }
    maybeSingle() {
      return this.result(true);
    }
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return this.result(false).then(resolve, reject);
    }
  }
  const db = {
    from: (table: string) => new Query(table),
    rpc: async (name: string) =>
      name === 'event_image_reuse_assessment'
        ? {
            data: {
              contract: 'current-event-artwork-reuse:v1',
              current_image: true,
              should_flag: true,
              event_count: 245,
              same_recurrence_cluster: false,
            },
            error: null,
          }
        : name.startsWith('claim_event_image_quality')
          ? { data: [{ event_id: eventId, image_url: imageUrl }], error: null }
          : { data: null, error: null },
  };
  let handler: ((req: Request) => Promise<Response>) | undefined;
  const modules: Record<string, unknown> = {
    '../_shared/r2-mirror-warm.ts': { r2PublicStorageUrl: (url: string) => url },
    './accepted-reuse.ts': acceptance,
    '../_shared/supabase-client.ts': {
      getServiceClient: () => db,
      jsonResponse: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
      errorResponse: (message: string, status = 500) =>
        new Response(JSON.stringify({ error: message }), { status }),
      corsResponse: () => new Response(null, { status: 204 }),
      requireInternalOrAdmin: async () => null,
    },
    '../_shared/webhook-auth.ts': { hasValidWebhookSecret: () => true },
    '../_shared/ssrf-guard.ts': { assertPublicHttpUrl: (url: string) => new URL(url) },
    '../_shared/image-probe.ts': {
      probeForRole: async () => ({
        url: imageUrl,
        passed: options.passed !== false,
        status: 200,
        contentType: 'image/jpeg',
        bytes: 30000,
        width: 1200,
        height: 800,
        failReason: options.passed === false ? 'low_resolution' : null,
      }),
    },
  };
  const load = (name: string) => {
    if (!(name in modules)) throw new Error(`Unexpected runtime dependency: ${name}`);
    return modules[name];
  };
  // Execute the actual auditor with isolated dependencies; no network or credentials.
  new Function('require', 'Deno', 'crypto', 'fetch', 'exports', compiled)(
    load,
    {
      serve: (fn: typeof handler) => {
        handler = fn;
      },
    },
    webcrypto,
    async () => new Response(bytes, { headers: { 'content-type': 'image/jpeg' } }),
    {},
  );
  if (!handler) throw new Error('Auditor did not register a request handler');
  const response = await handler(
    new Request('https://example.org/audit', {
      method: 'POST',
      body: JSON.stringify({ dry_run: false, batch_size: 1 }),
    }),
  );
  return { response, observations, inserted, queries };
}

describe('event image auditor persistence', () => {
  it('persists the observation and respects a count-only legacy acceptance scoped to this event', async () => {
    const result = await audit();
    expect(result.response.status).toBe(200);
    expect(result.observations).toHaveLength(1);
    expect(result.inserted).toHaveLength(0);
    const fallback = result.queries.find((query) => query.contains);
    expect(fallback?.filters).toEqual([
      ['event_id', eventId],
      ['issue_code', 'IMAGE_CONTENT_REUSED'],
      ['status', 'accepted'],
    ]);
    expect(fallback?.contains).toEqual({ url: imageUrl, content_hash: contentHash });
  });

  it.each([
    { event_id: '00000000-0000-4000-8000-000000000002', evidence: oldEvidence },
    { event_id: eventId, evidence: { ...oldEvidence, content_hash: 'b'.repeat(64) } },
    { event_id: eventId, evidence: { ...oldEvidence, url: 'https://example.org/other.jpg' } },
    { event_id: eventId, evidence: { ...oldEvidence, unreviewed_context: true } },
  ])('opens a review when the prior acceptance does not match: %j', async (prior) => {
    const result = await audit({
      prior: [
        {
          ...prior,
          status: 'accepted',
          issue_code: 'IMAGE_CONTENT_REUSED',
          evidence_hash: 'legacy',
        },
      ],
    });
    expect(result.response.status).toBe(200);
    expect(result.inserted.map((row) => row.issue_code)).toEqual(['IMAGE_CONTENT_REUSED']);
  });

  it('still records a new technical failure despite an artwork reuse acceptance', async () => {
    const result = await audit({ passed: false });
    expect(result.response.status).toBe(200);
    expect(result.observations[0].probe_status).toBe('fail');
    expect(result.inserted.map((row) => row.issue_code)).toEqual(['IMAGE_LOW_RESOLUTION']);
    expect(result.queries.some((query) => query.contains)).toBe(false);
  });

  it('fails closed when loading a previous acceptance fails', async () => {
    const result = await audit({ fallbackError: true });
    expect(result.response.status).toBe(500);
    expect(result.inserted).toHaveLength(0);
    expect(result.observations).toHaveLength(1);
  });
});
