#!/usr/bin/env node
/**
 * Expand abbreviated street-type words in venues.street (variant 1 of the
 * address plan, docs/plans/2026-12-17-address-normalization.md §13), using the
 * per-country rules in src/lib/streetAbbrev.ts: "Oranienburger Str." and
 * "Oranienburger Straße" -> "Oranienburger Strasse" (DE/AT/CH/LI, one
 * spelling site-wide),
 * "13th St" -> "13th Street" (US/CA, trailing type word only, never a leading
 * "St" = Saint).
 *
 * DRY RUN BY DEFAULT. It reports how many streets would change, per rule and
 * per country, with samples. Nothing is written unless --apply is given.
 *
 *   npx tsx scripts/data-quality/normalize-street-abbreviations.mjs
 *   npx tsx scripts/data-quality/normalize-street-abbreviations.mjs --country DE
 *   npx tsx scripts/data-quality/normalize-street-abbreviations.mjs --from-address
 *   npx tsx scripts/data-quality/normalize-street-abbreviations.mjs --apply --country DE
 *
 * Options:
 *   --apply          write the expanded street (default: report only).
 *                    Needs the Supabase CLI token (macOS keychain) or SUPABASE_PAT.
 *   --country XX     limit to one ISO-2 country (repeatable)
 *   --from-address   preview mode for venues whose street is still empty: parse
 *                    the free-text address with src/lib/addressParse.ts first,
 *                    then apply the rules. Shows what the rules will do once the
 *                    backlog fill has written the parts. Cannot be combined
 *                    with --apply.
 *   --limit N        stop after N venues read
 *   --samples N      samples per rule in the report (default 20)
 *
 * Reads: PostgREST. With SUPABASE_SERVICE_ROLE_KEY it sees every row; without
 * it, the public anon key from the frontend client, which does NOT see
 * safety-gated venues. The report states which key was used.
 *
 * Writes: one UPDATE per batch of 300 (the venues search trigger fires per
 * row). Each row is guarded on street still being exactly the text that was
 * read, so a row edited in between is skipped. The previous value and the rule
 * are stamped into enrichment_status.street_abbrev, so a change is reversible
 * from the row itself.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAddress } from '../../src/lib/addressParse.ts';
import { expandStreetAbbreviation, STREET_ABBREV_COUNTRIES } from '../../src/lib/streetAbbrev.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'xqeacpakadqfxjxjcewc';
const RULES_VERSION = 'street-abbrev@1';
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FROM_ADDRESS = args.includes('--from-address');
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const COUNTRIES = args
  .map((a, i) => (a === '--country' ? String(args[i + 1] ?? '').toUpperCase() : null))
  .filter((c) => c && /^[A-Z]{2}$/.test(c));
if (APPLY && FROM_ADDRESS) {
  console.error('--apply cannot be combined with --from-address (it only previews).');
  process.exit(2);
}
const PAGE = 1000;
const WRITE_BATCH = 300;
const SAMPLES_PER_BUCKET = args.includes('--samples')
  ? Number(args[args.indexOf('--samples') + 1])
  : 20;

const URL = process.env.SUPABASE_URL || `https://${PROJECT}.supabase.co`;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON = readFileSync(resolve(ROOT, 'src/integrations/supabase/client.ts'), 'utf8').match(
  /eyJ[A-Za-z0-9._-]+/,
)?.[0];
const KEY = SERVICE || ANON;
if (!KEY) throw new Error('no key: set SUPABASE_SERVICE_ROLE_KEY');
const ROLE = SERVICE ? 'service_role' : 'anon';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${URL}/rest/v1/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    if (res.ok) return res.json();
    const body = await res.text();
    if (attempt < 5 && (res.status >= 500 || res.status === 429)) {
      await sleep(2000 * attempt);
      continue;
    }
    throw new Error(`${path} -> HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
}

function pat() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT;
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8');
}
const TOKEN = APPLY ? pat() : null;
const q = (s) => (s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);

async function sql(query, attempt = 0) {
  let res;
  try {
    res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
  } catch (e) {
    if (attempt >= 5) throw e;
    await sleep(2000 * 2 ** attempt);
    return sql(query, attempt + 1);
  }
  if (res.ok) return res.json();
  const body = (await res.text()).slice(0, 300);
  if ((res.status >= 500 || res.status === 429) && attempt < 5) {
    await sleep(2000 * 2 ** attempt);
    return sql(query, attempt + 1);
  }
  throw new Error(`mgmt API ${res.status}: ${body}`);
}

const stats = { read: 0, with_street: 0, no_rule_country: 0, unchanged: 0, would_change: 0 };
if (FROM_ADDRESS) stats.not_parsed = 0;
if (APPLY) Object.assign(stats, { written: 0, skipped_on_write: 0 });
const byRule = {};
const byCountry = {};
const samples = {};
const pending = [];

async function flush() {
  if (!APPLY || pending.length === 0) return;
  const batch = pending.splice(0, pending.length);
  const values = batch
    .map((r) => `(${q(r.id)}::uuid, ${q(r.from)}, ${q(r.to)}, ${q(r.rule)})`)
    .join(',\n');
  const rows = await sql(`
    with v(id, old_street, new_street, rule) as (values ${values})
    update public.venues t
       set street = v.new_street,
           enrichment_status = coalesce(t.enrichment_status, '{}'::jsonb)
             || jsonb_build_object('street_abbrev', jsonb_build_object(
                  'source', ${q(RULES_VERSION)}, 'rule', v.rule,
                  'from', v.old_street, 'at', now()))
      from v
     where t.id = v.id
       and t.street = v.old_street
    returning t.id`);
  stats.written += rows.length;
  stats.skipped_on_write += batch.length - rows.length;
}

// Read the whole venues table in id order and filter here: any server-side
// filter (country, street null) turns the keyset read into a scan that hits
// the anon statement timeout. Same approach as measure-address-phase0.mjs.
const countryById = new Map(
  (await get('countries?select=id,code,name&limit=1000')).map((c) => [c.id, c]),
);
const wanted = (code) =>
  COUNTRIES.length ? COUNTRIES.includes(code) : STREET_ABBREV_COUNTRIES.includes(code);
const cityName = new Map();
if (FROM_ADDRESS) {
  for (let lastCity = '00000000-0000-0000-0000-000000000000'; ;) {
    const rows = await get(`cities?select=id,name&id=gt.${lastCity}&order=id&limit=${PAGE}`);
    for (const c of rows) cityName.set(c.id, c.name);
    if (rows.length < PAGE) break;
    lastCity = rows[rows.length - 1].id;
  }
}
const select = 'id,street,address,postal_code,state,city,city_id,country_id,duplicate_of_id';

let last = '00000000-0000-0000-0000-000000000000';
outer: for (;;) {
  const rows = await get(`venues?select=${select}&id=gt.${last}&order=id&limit=${PAGE}`);
  if (!rows.length) break;
  last = rows[rows.length - 1].id;

  for (const row of rows) {
    if (row.duplicate_of_id) continue;
    if (FROM_ADDRESS ? row.street || !row.address : !row.street) continue;
    const country = countryById.get(row.country_id);
    const cc = country?.code ?? '??';
    if (COUNTRIES.length && !COUNTRIES.includes(cc)) continue;
    if (stats.read >= LIMIT) break outer;
    stats.read++;
    if (!wanted(cc)) {
      stats.no_rule_country++;
      continue;
    }
    let street = row.street;
    if (FROM_ADDRESS) {
      const p = parseAddress({
        address: row.address,
        countryCode: cc,
        postalCode: row.postal_code,
        city: cityName.get(row.city_id) ?? row.city,
        state: row.state,
        country: country?.name,
      });
      if (!p.ok) {
        stats.not_parsed++;
        continue;
      }
      street = p.street;
    }
    stats.with_street++;
    byCountry[cc] ??= { streets: 0, would_change: 0 };
    byCountry[cc].streets++;

    const r = expandStreetAbbreviation(street, cc);
    if (!r) {
      stats.unchanged++;
      continue;
    }
    stats.would_change++;
    byCountry[cc].would_change++;
    byRule[r.rule] = (byRule[r.rule] ?? 0) + 1;
    samples[r.rule] ??= [];
    if (samples[r.rule].length < SAMPLES_PER_BUCKET) {
      samples[r.rule].push({ id: row.id, country: cc, from: street, to: r.street });
    }
    pending.push({ id: row.id, from: street, to: r.street, rule: r.rule });
    if (pending.length >= WRITE_BATCH) await flush();
  }
  if (!APPLY) pending.length = 0;
  console.error(`  read ${stats.read}, would change ${stats.would_change}`);
}
await flush();

const report = {
  mode: APPLY ? 'apply' : FROM_ADDRESS ? 'preview-from-address' : 'dry-run',
  rules: RULES_VERSION,
  role: ROLE === 'anon' ? 'anon (safety-gated venues NOT included)' : ROLE,
  countries: COUNTRIES.length ? COUNTRIES : 'all',
  at: new Date().toISOString(),
  stats,
  by_rule: Object.fromEntries(Object.entries(byRule).sort((a, b) => b[1] - a[1])),
  by_country: Object.fromEntries(
    Object.entries(byCountry).sort((a, b) => b[1].streets - a[1].streets),
  ),
  samples,
};

const out = resolve(
  ROOT,
  'scripts/data-quality/out',
  `street-abbrev-${report.at.slice(0, 10)}-${report.mode}.json`,
);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, samples: undefined }, null, 2));
console.log(`report: ${out}`);
