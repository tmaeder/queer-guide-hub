#!/usr/bin/env node
// Typesense typo-tolerant duplicate candidate generator. DRY RUN by default.
//
//   TYPESENSE_URL=… TYPESENSE_ADMIN_KEY=… node scripts/data-quality/typesense-dedup-candidates.mjs \
//     [--types venue,hotel,organization] [--limit 2000] [--apply]
//
// --apply additionally needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY and only
// ever INSERTS review rows into dedup_review_queue (source='typesense'). It
// never merges: Typesense holds public documents only, so it cannot see a
// safety-gated twin, and name-only evidence may not merge (namesake rule).
// Confidence stays <= 0.70 (MAX_CONFIDENCE) so run_dedup_review_autoapprove,
// which merges above 0.70 for organizations and hotels, leaves them for a human.
// Pairs a human already rejected are skipped. Progress is checkpointed to
// scripts/data-quality/out/typesense-dedup.checkpoint.json; delete it to restart.
//
// Events are excluded on purpose: same-title events in one city are usually a
// recurring series, which this repo groups and never merges.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { orderPair, scorePair } from '../lib/typesense-dedup.mjs';

const COLLECTION = 'queer_guide_public_v1';
const ALLOWED_TYPES = new Set(['venue', 'hotel', 'organization']);
const BATCH = 40; // searches per multi_search request
const PAUSE_MS = 250; // between batches; the NAS is shared with live search
const CHECKPOINT = new URL('./out/typesense-dedup.checkpoint.json', import.meta.url);

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const apply = args.includes('--apply');
const types = arg('types', 'venue,hotel,organization').split(',');
const limit = Number(arg('limit', '2000'));
for (const t of types) if (!ALLOWED_TYPES.has(t)) throw new Error(`unsupported type ${t}`);

const { TYPESENSE_URL, TYPESENSE_ADMIN_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!TYPESENSE_URL || !TYPESENSE_ADMIN_KEY) throw new Error('Set TYPESENSE_URL and TYPESENSE_ADMIN_KEY');
if (!URL.canParse(TYPESENSE_URL)) {
  throw new Error(`TYPESENSE_URL must be a full URL such as http://127.0.0.1:8108, got "${TYPESENSE_URL}"`);
}
if (apply && (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error('--apply needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
}

async function ts(path, init = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(new URL(path, TYPESENSE_URL), {
      ...init,
      headers: { 'content-type': 'application/json', 'x-typesense-api-key': TYPESENSE_ADMIN_KEY },
      signal: AbortSignal.timeout(60000),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (res.ok) return res;
    const retryable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 4) throw new Error(`Typesense ${path} ${res.status}: ${await res.text()}`);
    await delay(1000 * 2 ** attempt);
  }
}

async function exportDocs(type) {
  const q = new URLSearchParams({
    filter_by: `type:=${type}`,
    include_fields: 'id,entityId,type,title,city,_geoloc',
  });
  const text = await (await ts(`/collections/${COLLECTION}/documents/export?${q}`)).text();
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

const quote = (s) => `\`${String(s).replace(/`/g, '')}\``;

async function rest(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
      prefer: 'return=minimal',
    },
  });
  return { status: res.status, body: res.ok ? (res.status === 204 ? null : await res.json()) : await res.text() };
}

async function enqueue(pair) {
  const [keep, drop] = orderPair(pair.a, pair.b);
  const filter = `or=(and(keep_id.eq.${keep.entityId},drop_id.eq.${drop.entityId}),and(keep_id.eq.${drop.entityId},drop_id.eq.${keep.entityId}))`;
  const existing = await rest(`dedup_review_queue?select=status&entity_type=eq.${keep.type}&${filter}`);
  if (existing.status !== 200) return 'error';
  if (existing.body.length) return existing.body.some((r) => r.status === 'rejected') ? 'rejected_before' : 'already_queued';
  const ins = await rest('dedup_review_queue', {
    method: 'POST',
    body: JSON.stringify({
      entity_type: keep.type,
      keep_id: keep.entityId,
      drop_id: drop.entityId,
      confidence: pair.confidence,
      reason: `typesense_${pair.arm}`,
      source: 'typesense',
      cluster: {
        keep: { title: keep.title, city: keep.city },
        drop: { title: drop.title, city: drop.city },
        distance_m: pair.distance_m,
        match_type: `typesense_${pair.arm}`,
      },
    }),
  });
  if (ins.status === 201) return 'queued';
  return String(ins.body).includes('23505') ? 'already_queued' : 'error'; // open-pair index won a race
}

const checkpoint = JSON.parse(await readFile(CHECKPOINT, 'utf8').catch(() => '{}'));
// `pairs` lists every candidate with ids, so a dry run's output can be queued
// for review from a machine that holds the database key.
const report = { mode: apply ? 'apply' : 'dry_run', types: {}, samples: [], pairs: [] };
let examined = 0;

for (const type of types) {
  const docs = (await exportDocs(type)).filter((d) => d.entityId && d.city && d.title);
  const byId = new Map(docs.map((d) => [d.id, d]));
  const seen = new Set();
  const stats = { docs: docs.length, examined: 0, despace: 0, typo: 0, queued: 0, already_queued: 0, rejected_before: 0, error: 0 };
  // Dry runs always start from 0; only --apply resumes and records progress.
  const start = apply ? (checkpoint[type] ?? 0) : 0;

  for (let i = start; i < docs.length && examined < limit; i += BATCH) {
    const slice = docs.slice(i, i + BATCH);
    const searches = slice.map((d) => ({
      collection: COLLECTION,
      q: d.title,
      query_by: 'title',
      filter_by: `type:=${type} && city:=${quote(d.city)}`,
      num_typos: 2,
      per_page: 6,
      include_fields: 'id',
    }));
    const { results } = await (await ts('/multi_search', { method: 'POST', body: JSON.stringify({ searches }) })).json();
    for (const [k, result] of results.entries()) {
      const a = slice[k];
      for (const hit of result.hits ?? []) {
        const b = byId.get(hit.document.id);
        const key = [a.id, b?.id].sort().join('|');
        if (!b || b.id === a.id || seen.has(key)) continue;
        seen.add(key);
        const scored = scorePair(a, b);
        if (!scored) continue;
        stats[scored.arm] += 1;
        const pair = { a, b, ...scored };
        if (report.samples.length < 50) report.samples.push({ a: a.title, b: b.title, city: a.city, ...scored });
        const [keep, drop] = orderPair(a, b);
        report.pairs.push({ entity_type: type, keep_id: keep.entityId, drop_id: drop.entityId, keep_title: keep.title, drop_title: drop.title, city: keep.city, ...scored });
        if (apply) stats[await enqueue(pair)] += 1;
      }
    }
    stats.examined += slice.length;
    examined += slice.length;
    if (apply) {
      checkpoint[type] = i + slice.length;
      await mkdir(new URL('./out/', import.meta.url), { recursive: true });
      await writeFile(CHECKPOINT, JSON.stringify(checkpoint));
    }
    await delay(PAUSE_MS);
  }
  report.types[type] = stats;
}

console.log(JSON.stringify(report, null, 2));
if (Object.values(report.types).some((s) => s.error)) process.exitCode = 1;
