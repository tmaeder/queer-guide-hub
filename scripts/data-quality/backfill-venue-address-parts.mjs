#!/usr/bin/env node
/**
 * Fill venues.street / house_number / address_extra for venues that only have
 * a free-text address, using the conservative parser in src/lib/addressParse.ts.
 *
 * DRY RUN BY DEFAULT. It reads every live venue without a street, parses the
 * address, and writes a report: how many parse, how many are refused and why,
 * and a sample of both per country. Nothing is written to the database unless
 * --apply is given. Read the report (above all the parsed samples) before
 * applying: a wrong split replaces a correct address on the venue page.
 *
 *   npx tsx scripts/data-quality/backfill-venue-address-parts.mjs
 *   npx tsx scripts/data-quality/backfill-venue-address-parts.mjs --country DE
 *   npx tsx scripts/data-quality/backfill-venue-address-parts.mjs --apply --country DE
 *
 * Options:
 *   --apply            write the parsed parts (default: report only)
 *   --country XX       limit to one ISO-2 country (repeatable)
 *   --limit N          stop after N venues read
 *
 * Auth: Supabase Management API via the macOS-keychain CLI token (house
 * pattern, same as backfill-venue-postal.mjs; set SUPABASE_PAT to override).
 *
 * Writes: one UPDATE per batch of 300 (the venues search trigger fires per
 * row, so batches stay at the size this repo uses for venue backfills). Each
 * row is guarded on `street is null` AND on the address being exactly the text
 * that was parsed, so a row edited between read and write is skipped, and the
 * parse is stamped into enrichment_status.address_parts for provenance and
 * reversal.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAddress } from '../../src/lib/addressParse.ts';

const PROJECT = 'xqeacpakadqfxjxjcewc';
const PARSER_VERSION = 'address-parse@1';
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const COUNTRIES = args
  .map((a, i) => (a === '--country' ? String(args[i + 1] ?? '').toUpperCase() : null))
  .filter((c) => c && /^[A-Z]{2}$/.test(c));
const PAGE = 1000;
const WRITE_BATCH = 300;
const SAMPLES_PER_BUCKET = 15;

function token() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT;
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8');
}
const TOKEN = token();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    console.error(`  mgmt API ${res.status}, retry ${attempt + 1}/5`);
    await sleep(2000 * 2 ** attempt);
    return sql(query, attempt + 1);
  }
  throw new Error(`mgmt API ${res.status}: ${body}`);
}

const countryFilter = COUNTRIES.length ? `and co.code in (${COUNTRIES.map(q).join(',')})` : '';

const stats = { read: 0, parsed: 0, refused: 0, written: 0, skipped_on_write: 0 };
const byReason = {};
const byCountry = {};
const samples = { parsed: {}, refused: {} };
const pending = [];

function sample(kind, key, row) {
  samples[kind][key] ??= [];
  if (samples[kind][key].length < SAMPLES_PER_BUCKET) samples[kind][key].push(row);
}

async function flush() {
  if (!APPLY || pending.length === 0) return;
  const batch = pending.splice(0, pending.length);
  const values = batch
    .map(
      (r) =>
        `(${q(r.id)}::uuid, ${q(r.address)}, ${q(r.street)}, ${q(r.houseNumber)}, ${q(r.addressExtra)})`,
    )
    .join(',\n');
  const stamp = `jsonb_build_object('source', ${q(PARSER_VERSION)}, 'at', now())`;
  const rows = await sql(`
    with v(id, address, street, house_number, address_extra) as (values ${values})
    update public.venues t
       set street = v.street,
           house_number = v.house_number,
           address_extra = v.address_extra,
           enrichment_status = coalesce(t.enrichment_status, '{}'::jsonb)
             || jsonb_build_object('address_parts', ${stamp})
      from v
     where t.id = v.id
       and t.street is null
       and t.address = v.address
    returning t.id`);
  stats.written += rows.length;
  stats.skipped_on_write += batch.length - rows.length;
}

let lastId = '00000000-0000-0000-0000-000000000000';
for (;;) {
  if (stats.read >= LIMIT) break;
  const rows = await sql(`
    select v.id, v.address, v.postal_code, v.state,
           coalesce(c.name, v.city) as city, co.code as country_code, co.name as country
      from public.venues v
      left join public.cities c on c.id = v.city_id
      left join public.countries co on co.id = v.country_id
     where v.street is null
       and v.duplicate_of_id is null
       and v.id > ${q(lastId)}::uuid
       ${countryFilter}
     order by v.id
     limit ${PAGE}`);
  if (!rows.length) break;
  lastId = rows[rows.length - 1].id;

  for (const row of rows) {
    if (stats.read >= LIMIT) break;
    stats.read++;
    const cc = row.country_code ?? '??';
    byCountry[cc] ??= { read: 0, parsed: 0 };
    byCountry[cc].read++;

    const r = parseAddress({
      address: row.address,
      countryCode: row.country_code,
      postalCode: row.postal_code,
      city: row.city,
      state: row.state,
      country: row.country,
    });
    if (r.ok) {
      stats.parsed++;
      byCountry[cc].parsed++;
      sample('parsed', cc, {
        id: row.id,
        address: row.address,
        street: r.street,
        house_number: r.houseNumber,
        address_extra: r.addressExtra,
      });
      pending.push({ id: row.id, address: row.address, ...r });
      if (pending.length >= WRITE_BATCH) await flush();
    } else {
      stats.refused++;
      byReason[r.reason] = (byReason[r.reason] ?? 0) + 1;
      sample('refused', r.reason, { id: row.id, country: cc, address: row.address });
    }
  }
  console.error(`  read ${stats.read}, parsed ${stats.parsed}, written ${stats.written}`);
}
await flush();

const report = {
  mode: APPLY ? 'apply' : 'dry-run',
  parser: PARSER_VERSION,
  countries: COUNTRIES.length ? COUNTRIES : 'all',
  at: new Date().toISOString(),
  stats,
  parse_rate: stats.read ? +(stats.parsed / stats.read).toFixed(3) : null,
  refused_by_reason: byReason,
  by_country: Object.fromEntries(
    Object.entries(byCountry)
      .sort((a, b) => b[1].read - a[1].read)
      .map(([k, v]) => [k, { ...v, rate: +(v.parsed / v.read).toFixed(3) }]),
  ),
  samples,
};

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(
  here,
  'out',
  `venue-address-parts-${report.at.slice(0, 10)}-${report.mode}.json`,
);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, samples: undefined, by_country: undefined }, null, 2));
console.log(`report: ${out}`);
