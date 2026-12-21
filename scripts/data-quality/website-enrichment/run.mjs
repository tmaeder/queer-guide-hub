import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { crawlWebsite } from './crawl.mjs';

const { values } = parseArgs({ options: {
  report: { type: 'string' },
  limit: { type: 'string', default: '20' },
  'write-suggestions': { type: 'boolean', default: false },
} });
const limit = Number(values.limit);
if (!values.report || !Number.isInteger(limit) || limit < 1 || limit > 200) {
  throw new Error('Use --report PATH and --limit between 1 and 200');
}
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const project = new URL(process.env.SUPABASE_URL);
if (!key || project.protocol !== 'https:' || project.username || project.password || project.port ||
    !/^[a-z0-9]+\.supabase\.co$/.test(project.hostname)) {
  throw new Error('Set SUPABASE_URL to a hosted Supabase project and set SUPABASE_SERVICE_ROLE_KEY');
}

async function api(path, body) {
  const response = await fetch(new URL('/rest/v1/' + path, project), {
    method: body ? 'POST' : 'GET',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('Supabase request failed with HTTP ' + response.status);
  return response.json();
}

async function listTargets() {
  const sources = [
    { table: 'venues', eligibility: { review_status: 'eq.approved', closed_at: 'is.null' }, after: null, due: [] },
    { table: 'organizations', eligibility: { status: 'eq.active' }, after: null, due: [] },
  ];
  const targets = [];
  while (targets.length < limit && sources.length) {
    const source = sources.shift();
    while (!source.due.length) {
      const page = new URLSearchParams({
        select: 'id',
        order: 'id',
        limit: '35',
        safety_gated: 'not.is.true',
        website: 'not.is.null',
        duplicate_of_id: 'is.null',
        ...source.eligibility,
        ...(source.after ? { id: 'gt.' + source.after } : {}),
      });
      const records = await api(source.table + '?' + page);
      if (!records.length) break;
      source.after = records.at(-1).id;
      const due = new URLSearchParams({
        select: 'record_type,record_id,website,property_only',
        record_type: 'eq.' + source.table,
        record_id: 'in.(' + records.map(row => row.id).join(',') + ')',
        order: 'record_id',
      });
      source.due = await api('content_enrichment_due?' + due);
    }
    if (source.due.length) {
      targets.push(source.due.shift());
      sources.push(source);
    }
  }
  return targets;
}

const report = [];
const visited = new Map();
const blockedHosts = new Set();
const targets = await listTargets();
for (const target of targets) {
  const cacheKey = JSON.stringify([target.website, target.property_only]);
  if (!visited.has(cacheKey)) {
    let host;
    try {
      host = new URL(/^https?:\/\//i.test(target.website) ? target.website : 'https://' + target.website)
        .hostname.replace(/^www\./, '');
      if (blockedHosts.has(host)) throw new Error('blocked');
      if (visited.size) await delay(1100);
      const result = await crawlWebsite(target.website, { maxContactPages: target.property_only ? 0 : 3 });
      if (result.status === 'blocked') blockedHosts.add(host);
      visited.set(cacheKey, result);
    } catch (error) {
      let status = 'unavailable';
      if (error.message === 'blocked') {
        status = 'blocked';
        if (host) blockedHosts.add(host);
      }
      if (['unsafe', 'off_site', 'Invalid URL'].includes(error.message)) status = 'unsafe';
      visited.set(cacheKey, { status, suggestions: [] });
    }
  }
  const result = visited.get(cacheKey);
  report.push({ ...target, ...result, suggestions: result.suggestions.slice(0, 100) });
}

await writeFile(values.report, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
let added = 0;
if (values['write-suggestions']) {
  for (const row of report) {
    added += await api('rpc/record_website_enrichment', {
      p_record_type: row.record_type,
      p_record_id: row.record_id,
      p_website: row.website,
      p_status: row.status,
      p_items: row.suggestions,
    });
  }
}
console.log(JSON.stringify({ scanned: report.length, suggestionsStored: added }));
