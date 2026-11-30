import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.Deno = { env: { get: key => key === 'IMAGE_CDN_ADMIN_SECRET' ? 'synthetic-test-secret' : undefined } };
const { processQualityLogoJobs } = await import('../../supabase/functions/_shared/logo-quality-worker.ts');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect x="12" y="12" width="488" height="488" fill="#123456"/></svg>';
const job = (recovery = false) => ({ entity_table: 'venues', entity_id: '00000000-0000-4000-8000-000000000001', entity_name: 'Blue Bar',
  expected_url: null, expected_website: recovery ? 'https://dead.example/' : 'https://business.example/',
  lease: '00000000-0000-4000-8000-000000000002', evidence: recovery ? { source_repair: { version: 1, case_id: '00000000-0000-4000-8000-000000000003' } } : {} });
const source = { website: 'https://new.example/', source_id: '00000000-0000-4000-8000-000000000004', source_url: 'https://directory.example/blue', payload_hash: 'a'.repeat(64) };

function database({ ordinary = [], recovery = [], recoveryError = false, finishError = false, cache = null } = {}) {
  const calls = [];
  const db = {
    calls,
    from(table) {
      const response = () => ({ data: table === 'logo_platform_domains' ? [{ value: 'facebook', match_mode: 'label', class: 'social' }] : [], error: null });
      const query = { select() { return this; }, eq() { return this; }, in() { return this; }, gte() { return this; }, limit() { return this; },
        async maybeSingle() { return { data: table === 'logo_quality_jobs' ? cache : { city: 'City' }, error: null }; },
        then(resolve, reject) { return Promise.resolve(response()).then(resolve, reject); } };
      return query;
    },
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'logo_quality_claim') return { data: ordinary, error: null };
      if (name === 'logo_quality_claim_recovery') return { data: recoveryError ? null : recovery, error: recoveryError ? { message: 'synthetic unavailable recovery' } : null };
      if (name === 'logo_quality_repair_sources') return { data: [source], error: null };
      if (name === 'logo_quality_finish') return { data: finishError ? null : args.p_outcome, error: finishError ? { message: 'synthetic writer refusal' } : null };
      if (name === 'release_review_source_verification') return { data: true, error: null };
      throw new Error('Unexpected RPC ' + name);
    },
  };
  return db;
}

async function withSources(run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input); calls.push(url);
    if (init?.method === 'PUT') return new Response(null, { status: 204 });
    if (url.startsWith('https://dead.example/')) return new Response(null, { status: 404 });
    if (url.endsWith('/logo.svg')) return new Response(svg, { headers: { 'content-type': 'image/svg+xml' } });
    return new Response('<title>Blue Bar</title><header><img src="/logo.svg" alt="Blue Bar logo"></header>', { headers: { 'content-type': 'text/html' } });
  };
  try { await run(calls); } finally { globalThis.fetch = original; }
}

test('recovery uses explicit source discovery and retains provenance through native finish', async () => {
  const db = database({ recovery: [job(true)], cache: { candidate_url: 'https://img.queer.guide/logos/' + 'b'.repeat(64) + '.svg',
    status: 'review', evidence: { version: 2, automatic: false, verified_locality: 'City' } } });
  await withSources(async calls => {
    const result = await processQualityLogoJobs(db, 'all', 4, false, true);
    assert.equal(result.repaired, 1);
    assert.ok(calls.includes('https://new.example/'));
    const saved = db.calls.find(c => c.name === 'logo_quality_finish').args;
    assert.equal(saved.p_outcome, 'repaired');
    assert.deepEqual(saved.p_evidence.recovered_from, source);
    assert.equal(saved.p_evidence.source_repair.version, 1);
    assert.equal(db.calls.filter(c => c.name === 'release_review_source_verification').length, 1);
  });
});
test('ordinary work consumes capacity first; full batches do not claim additional recovery', async () => {
  const db = database({ ordinary: Array.from({ length: 4 }, () => job()) });
  await withSources(async () => {
    const result = await processQualityLogoJobs(db, 'all', 4, false, true);
    assert.equal(result.processed, 4);
    assert.equal(db.calls.some(c => c.name === 'logo_quality_claim_recovery'), false);
  });
});
test('recovery schema outage does not strand already-claimed ordinary work', async () => {
  const db = database({ ordinary: [job()], recoveryError: true });
  await withSources(async () => {
    const result = await processQualityLogoJobs(db, 'all', 4, false, true);
    assert.equal(result.repaired, 1); assert.equal(result.source_repair_error, 1);
    assert.equal(db.calls.find(c => c.name === 'logo_quality_claim_recovery').args.p_limit, 3);
  });
});
test('writer failure releases shared case lease and never reports a repair', async () => {
  const db = database({ recovery: [job(true)], finishError: true });
  await withSources(async () => {
    const result = await processQualityLogoJobs(db, 'all', 4, false, true);
    assert.equal(result.repaired, undefined); assert.equal(result.error, 1);
    assert.equal(db.calls.filter(c => c.name === 'release_review_source_verification').length, 1);
    assert.equal(db.calls.at(-2).args.p_outcome, 'retry');
  });
});
test('dry run never claims recovery, writes outcomes or releases leases', async () => {
  const db = database();
  const result = await processQualityLogoJobs(db, 'all', 4, true, true);
  assert.equal(result.processed, 0); assert.deepEqual(db.calls, []);
});
