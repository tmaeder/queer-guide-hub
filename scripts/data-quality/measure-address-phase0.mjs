#!/usr/bin/env node
/**
 * Phase 0 of docs/plans/2026-12-17-address-normalization.md: measure the
 * addresses on venues, events, hotels and organizations. READ ONLY.
 *
 * For each table it reports how many rows carry an address, how many are blank
 * strings, and how many the production parser (src/lib/addressParse.ts, the
 * one the venue backlog driver uses) would split, with the refusal reasons, per
 * country. For venues it also splits by data_source. For events with a venue it
 * compares the event's own address text with the venue's.
 *
 *   npx tsx scripts/data-quality/measure-address-phase0.mjs
 *
 * Auth: reads PostgREST. With SUPABASE_SERVICE_ROLE_KEY set it sees every row;
 * without it, it uses the public anon key from the frontend client, which does
 * NOT see safety-gated venues/events/hotels/organizations (outing protection).
 * The report states which key was used so a partial measurement never reads as
 * a full one.
 *
 * Output: scripts/data-quality/out/address-phase0-<YYYY-MM-DD>.json and a
 * summary on stdout.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyNonAddress, parseAddress } from '../../src/lib/addressParse.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const URL = process.env.SUPABASE_URL || 'https://xqeacpakadqfxjxjcewc.supabase.co';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON = readFileSync(resolve(ROOT, 'src/integrations/supabase/client.ts'), 'utf8').match(
  /eyJ[A-Za-z0-9._-]+/,
)?.[0];
const KEY = SERVICE || ANON;
if (!KEY) throw new Error('no key: set SUPABASE_SERVICE_ROLE_KEY');
const ROLE = SERVICE ? 'service_role' : 'anon';
const PAGE = 1000;

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${URL}/rest/v1/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    if (res.ok) return res.json();
    const body = await res.text();
    if (attempt < 4 && (res.status >= 500 || res.status === 429)) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    throw new Error(`${path} -> HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
}

/** Keyset-paged read of a whole table (id order). */
async function readAll(table, select, filter = '') {
  const out = [];
  let last = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const rows = await get(
      `${table}?select=${select}&id=gt.${last}${filter}&order=id&limit=${PAGE}`,
    );
    out.push(...rows);
    if (rows.length < PAGE) return out;
    last = rows[rows.length - 1].id;
  }
}

const despace = (s) =>
  (s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const houseNumbers = (s) =>
  new Set((s ?? '').match(/\b\d+[a-z]?\b/gi)?.map((x) => x.toLowerCase()) ?? []);

const countries = new Map(
  (await get('countries?select=id,code,name&limit=500')).map((c) => [c.id, c]),
);
const cityRows = await readAll('cities', 'id,name,region_name');
const cities = new Map(cityRows.map((c) => [c.id, c.name]));
// Place names for classifyNonAddress: every country, city and (non-numeric)
// region name, folded the way the parser folds them.
const knownPlaces = new Set(
  [
    ...[...countries.values()].map((c) => c.name),
    ...cityRows.map((c) => c.name),
    ...cityRows.map((c) => c.region_name).filter((r) => r && !/\d/.test(r)),
  ]
    .filter(Boolean)
    .map(despace)
    .filter(Boolean),
);

function tally(rows, { cityOf, extra } = {}) {
  const t = {
    rows: rows.length,
    address_null: 0,
    address_blank: 0,
    address_present: 0,
    multiline: 0,
    parsed: 0,
    refusals: {},
    not_an_address: {},
    by_country: {},
    by_group: {},
  };
  const samples = { parsed: [], refused: [] };
  for (const r of rows) {
    if (r.address == null) {
      t.address_null++;
      continue;
    }
    if (!r.address.trim()) {
      t.address_blank++;
      continue;
    }
    t.address_present++;
    if (/\n/.test(r.address)) t.multiline++;
    const co = countries.get(r.country_id);
    const cc = co?.code ?? '??';
    const res = parseAddress({
      address: r.address,
      countryCode: co?.code ?? null,
      postalCode: r.postal_code,
      city: cityOf ? cityOf(r) : null,
      state: r.state,
      country: co?.name ?? null,
      knownPlaces,
    });
    const bc = (t.by_country[cc] ??= { n: 0, parsed: 0, refusals: {} });
    bc.n++;
    const g = extra ? extra(r) : null;
    const bg = g ? (t.by_group[g] ??= { n: 0, parsed: 0 }) : null;
    if (bg) bg.n++;
    if (res.ok) {
      t.parsed++;
      bc.parsed++;
      if (bg) bg.parsed++;
      if (samples.parsed.length < 40 && Math.random() < 0.01)
        samples.parsed.push({ cc, address: r.address, ...res });
    } else {
      t.refusals[res.reason] = (t.refusals[res.reason] ?? 0) + 1;
      if (res.nonAddress)
        t.not_an_address[res.nonAddress] = (t.not_an_address[res.nonAddress] ?? 0) + 1;
      bc.refusals[res.reason] = (bc.refusals[res.reason] ?? 0) + 1;
      if (samples.refused.length < 40 && Math.random() < 0.01)
        samples.refused.push({ cc, address: r.address, reason: res.reason });
    }
  }
  return { t, samples };
}

const report = { measured_at: new Date().toISOString(), role: ROLE, tables: {} };

console.error('reading venues…');
const venues = await readAll(
  'venues',
  'id,address,postal_code,state,city,city_id,country_id,data_source,street',
  '&duplicate_of_id=is.null',
);
report.tables.venues = tally(venues, {
  cityOf: (r) => cities.get(r.city_id) ?? r.city,
  extra: (r) => r.data_source ?? '(none)',
});
report.tables.venues.t.street_filled = venues.filter((v) => v.street).length;
const venueById = new Map(venues.map((v) => [v.id, v]));

console.error('reading events…');
const events = await readAll(
  'events',
  'id,address,postal_code,state,city,city_id,country_id,venue_id',
  '&duplicate_of_id=is.null',
);
const withVenue = events.filter((e) => e.venue_id);
const withoutVenue = events.filter((e) => !e.venue_id);
report.tables.events_without_venue = tally(withoutVenue, {
  cityOf: (r) => cities.get(r.city_id) ?? r.city,
});

// Events with a venue: the plan says they inherit the venue's address. Compare
// the event's own text with the venue's to see how often they disagree.
const cmp = {
  with_venue: withVenue.length,
  venue_not_readable: 0,
  event_has_no_address: 0,
  venue_has_no_address: 0,
  // The venue's text is not an address (classifyNonAddress): decision 3 must not
  // copy it onto the event; the event's own address is the better one there.
  venue_not_an_address: {},
  same_text: 0,
  one_contains_other: 0,
  shared_house_number: 0,
  different: 0,
  different_samples: [],
};
for (const e of withVenue) {
  const v = venueById.get(e.venue_id);
  if (!v) {
    cmp.venue_not_readable++;
    continue;
  }
  if (!e.address?.trim()) {
    cmp.event_has_no_address++;
    continue;
  }
  if (!v.address?.trim()) {
    cmp.venue_has_no_address++;
    continue;
  }
  const vco = countries.get(v.country_id);
  const vKind = classifyNonAddress({
    address: v.address,
    countryCode: vco?.code ?? null,
    postalCode: v.postal_code,
    city: cities.get(v.city_id) ?? v.city,
    state: v.state,
    country: vco?.name ?? null,
    knownPlaces,
  });
  if (vKind) {
    cmp.venue_not_an_address[vKind] = (cmp.venue_not_an_address[vKind] ?? 0) + 1;
    continue;
  }
  const a = despace(e.address);
  const b = despace(v.address);
  if (a === b) cmp.same_text++;
  else if (a.includes(b) || b.includes(a)) cmp.one_contains_other++;
  else {
    const ha = houseNumbers(e.address);
    const shared = [...houseNumbers(v.address)].some((n) => ha.has(n));
    if (shared) cmp.shared_house_number++;
    else {
      cmp.different++;
      if (cmp.different_samples.length < 40 && Math.random() < 0.05)
        cmp.different_samples.push({ event_id: e.id, event: e.address, venue: v.address });
    }
  }
}
report.tables.events_with_venue = cmp;

console.error('reading hotels…');
const hotels = await readAll('hotels', 'id,address,postal_code,state,city,city_id,country_id');
report.tables.hotels = tally(hotels, { cityOf: (r) => cities.get(r.city_id) ?? r.city });

console.error('reading organizations…');
const orgs = await readAll('organizations', 'id,address,postal_code,state,city_id,country_id');
report.tables.organizations = tally(orgs, { cityOf: (r) => cities.get(r.city_id) });

const date = report.measured_at.slice(0, 10);
const out = resolve(ROOT, `scripts/data-quality/out/address-phase0-${date}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2) + '\n');

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
console.log(`role: ${ROLE}${ROLE === 'anon' ? ' (safety-gated rows NOT included)' : ''}`);
for (const [name, v] of Object.entries(report.tables)) {
  if (!v.t) {
    console.log(`\n${name}:`, JSON.stringify({ ...v, different_samples: undefined }));
    continue;
  }
  const t = v.t;
  console.log(
    `\n${name}: rows ${t.rows}, address ${t.address_present}, blank '' ${t.address_blank}, null ${t.address_null}, multiline ${t.multiline}, parsed ${t.parsed} (${pct(t.parsed, t.address_present)})`,
  );
  console.log('  refusals', JSON.stringify(t.refusals));
  console.log('  not an address', JSON.stringify(t.not_an_address));
  const top = Object.entries(t.by_country)
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 15)
    .map(([cc, c]) => `${cc} ${c.n} ${pct(c.parsed, c.n)}`);
  console.log('  by country', top.join(' | '));
  if (Object.keys(t.by_group).length) {
    const g = Object.entries(t.by_group)
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 15)
      .map(([k, c]) => `${k} ${c.n} ${pct(c.parsed, c.n)}`);
    console.log('  by source', g.join(' | '));
  }
}
console.log(`\nwritten: ${out}`);
