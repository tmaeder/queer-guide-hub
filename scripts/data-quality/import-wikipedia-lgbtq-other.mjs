#!/usr/bin/env node
// import-wikipedia-lgbtq-other.mjs — the non-organizations of the Wikipedia LGBTQ
// organizations trees, routed to their own content types:
//
//   festivals      Prides, film festivals, conferences, tournaments -> festivals (direct insert)
//   personalities  members, clergy, founders                        -> ingestion_staging (draft)
//   venues         bars, clubs, bookshops                           -> ingestion_staging
//
// Inputs: every out/lgbtq-orgs-*.json (the records the org importer drops) and
// every out/lgbtq-orgs-*-skipped.json (branches the org crawl skipped; crawl with
// --skipped). Wikidata is re-read here for the fields these types need.
//
// Persons land as visibility=draft, lgbti_connection=unclear: membership in an
// organization says nothing about a person's own identity, and a human reviews
// before anything is published. Branches that are not LGBTQ-movement membership
// (Romanian party politicians, anti-LGBT organizations, award recipients,
// affirming churches) are never routed anywhere.
//
// DEFAULT IS DRY-RUN. --apply writes. --list prints every routed record.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import {
  EXCLUSIONS,
  FESTIVAL_SAME,
  FULL_TREE_EXCLUSIONS,
  classifyOther as classify,
  festivalType,
  isNonOrg,
  nameKey,
  venueCategory,
} from './lib/wikipedia-orgs.mjs';

const PROJECT = 'xqeacpakadqfxjxjcewc';
const SOURCE_NAME = 'wikipedia-lgbtq-orgs-2027-01-01';
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const LIST = args.includes('--list');
// --close-defunct: after the venue pipeline has committed the staged rows, mark
// the historical ones permanently closed (source = their Wikipedia article).
const CLOSE_DEFUNCT = args.includes('--close-defunct');
const UA = 'QueerGuideResearch/1.0 (contact: tmaeder@me.com; low volume)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function token() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT;
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8');
}
const TOKEN = token();
async function sql(query, attempt = 0) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 8) {
    await sleep(Math.min(30000, 1000 * 2 ** attempt));
    return sql(query, attempt + 1);
  }
  if (!res.ok) throw new Error(`SQL ${res.status}: ${(await res.text()).slice(0, 400)}`);
  return res.json();
}
const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

async function fetchJSON(url, attempt = 0) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(Math.min(30000, 1000 * 2 ** attempt));
      return fetchJSON(url, attempt + 1);
    }
    return await res.json();
  } catch (e) {
    if (attempt < 5) {
      await sleep(Math.min(30000, 1000 * 2 ** attempt));
      return fetchJSON(url, attempt + 1);
    }
    throw e;
  }
}

if (CLOSE_DEFUNCT) {
  const r = await sql(`
    update public.venues v set
      closure_status = 'permanently_closed',
      closed_at = coalesce(v.closed_at, now()),
      closed_on = coalesce(v.closed_on, (s.normalized_data->'metadata'->>'closed')::date),
      closed_on_precision = case when v.closed_on is null and s.normalized_data->'metadata'->>'closed' is not null
                                 then 'year' else v.closed_on_precision end,
      closure_source = coalesce(v.closure_source, s.normalized_data->'metadata'->>'url')
    from public.ingestion_staging s
    where s.source_name = ${q(SOURCE_NAME)} and s.target_table = 'venues'
      and s.target_record_id = v.id
      and (s.normalized_data->'metadata'->>'defunct')::boolean
      and v.closure_status is distinct from 'permanently_closed'
    returning v.id`);
  const [left] = await sql(`
    select count(*) filter (where disposition = 'pending') pending,
           count(*) filter (where target_record_id is not null) committed,
           count(*) filter (where disposition = 'rejected') rejected
      from public.ingestion_staging where source_name = ${q(SOURCE_NAME)} and target_table = 'venues'`);
  console.log(`closed ${r.length}; venues staging: ${JSON.stringify(left)}`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Routing rules
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

const dir = new URL('./out/', import.meta.url).pathname;
const byKey = new Map();
const extractsByLang = {};
for (const f of readdirSync(dir)) {
  const m = f.match(/^lgbtq-orgs-([a-z]+)(-skipped|-roots)?\.json$/);
  if (!m) continue;
  const lang = m[1] === 'all' ? 'en' : m[1];
  const skipped = Boolean(m[2]);
  for (const r of JSON.parse(readFileSync(dir + f, 'utf8')).records) {
    const name = r.wikidataLabel || r.title.replace(/ \([^)]*\)$/, '');
    if (!skipped) {
      const excluded =
        EXCLUSIONS.has(r.title) ||
        FULL_TREE_EXCLUSIONS.has(r.title) ||
        FULL_TREE_EXCLUSIONS.has(r.wikidataLabel);
      if (!excluded && !isNonOrg(r.p31Labels)) continue; // an organization; the org importer owns it
    }
    const key = r.qid || `${lang}:${r.title}`;
    const e = byKey.get(key) ?? { ...r, name, langs: [], titles: [], skippedVia: [] };
    e.langs.push(lang);
    e.titles.push(r.title);
    e.skippedVia = [...new Set([...e.skippedVia, ...(r.skippedVia ?? [])])];
    byKey.set(key, e);
  }
  const ex = dir + f.replace(/\.json$/, '-extracts.json');
  try {
    const x = JSON.parse(readFileSync(ex, 'utf8'));
    extractsByLang[`${m[1]}${m[2] ?? ''}`] = x;
  } catch {}
}
// Pedophile advocacy and the like stay out of every content type.
for (const [k, e] of byKey) {
  if (/Man\/Boy|Martijn|pédérast|pederast/i.test(`${e.name} ${e.titles.join(' ')}`))
    byKey.delete(k);
}

// ---------------------------------------------------------------------------
// Wikidata: the fields the other content types need
// ---------------------------------------------------------------------------

const qids = [...new Set([...byKey.values()].map((e) => e.qid).filter(Boolean))];
const ent = new Map();
for (let i = 0; i < qids.length; i += 50) {
  const j = await fetchJSON(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels|sitelinks&languages=en&ids=${qids.slice(i, i + 50).join('|')}`,
  );
  for (const [id, v] of Object.entries(j.entities ?? {})) ent.set(id, v);
  await sleep(80);
}
const claim = (e, p) =>
  (e?.claims?.[p] ?? [])
    .filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue)
    .map((c) => c.mainsnak.datavalue.value);
const refIds = new Set();
for (const e of ent.values())
  for (const p of ['P31', 'P17', 'P131', 'P106', 'P27'])
    for (const v of claim(e, p)) refIds.add(v.id);
const label = new Map();
const refList = [...refIds];
for (let i = 0; i < refList.length; i += 50) {
  const j = await fetchJSON(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=en&ids=${refList.slice(i, i + 50).join('|')}`,
  );
  for (const [id, v] of Object.entries(j.entities ?? {})) label.set(id, v.labels?.en?.value ?? id);
  await sleep(80);
}
const L = (e, p) => claim(e, p).map((v) => label.get(v.id) ?? v.id);
const date = (v) => {
  const m = v?.time?.match(/^\+(\d{4})-(\d{2})-(\d{2})/);
  if (!m || Number(m[1]) < 1700) return null;
  return `${m[1]}-${m[2] === '00' ? '01' : m[2]}-${m[3] === '00' ? '01' : m[3]}`;
};

const countries = await sql('select id, name, code from public.countries');
const countryByName = new Map(countries.map((c) => [nameKey(c.name), c]));

function extractFor(e) {
  for (const k of Object.keys(extractsByLang)) {
    const x = extractsByLang[k];
    const en = x.en ?? (k.startsWith('all') ? x : null);
    if (en && e.enwikiTitle && en[e.enwikiTitle]) return { en: en[e.enwikiTitle] };
  }
  for (const k of Object.keys(extractsByLang)) {
    const x = extractsByLang[k];
    const lang = k.replace(/-(skipped|roots)$/, '');
    const local = x[lang] ?? (lang === 'all' ? x : null);
    for (const t of e.titles)
      if (local?.[t]) return lang === 'all' ? { en: local[t] } : { [lang]: local[t] };
  }
  return {};
}

const routed = { festival: [], person: [], venue: [] };
for (const e of byKey.values()) {
  const w = e.qid ? ent.get(e.qid) : null;
  const rec = { ...e, p31Labels: w ? L(w, 'P31') : e.p31Labels };
  const kind = classify({ ...rec, label: w?.labels?.en?.value });
  if (!kind) continue;
  const country = countryByName.get(nameKey(L(w, 'P17')[0] ?? L(w, 'P27')[0] ?? ''));
  const coord = claim(w, 'P625')[0];
  routed[kind].push({
    ...rec,
    label: w?.labels?.en?.value ?? e.name,
    enwikiTitle: w?.sitelinks?.enwiki?.title ?? e.enwikiTitle ?? null,
    country,
    place: L(w, 'P131')[0] ?? null,
    website: claim(w, 'P856')[0] ?? null,
    founded: date(claim(w, 'P571')[0]),
    dissolved: date(claim(w, 'P576')[0]) ?? date(claim(w, 'P3999')[0]),
    birth: date(claim(w, 'P569')[0]),
    death: date(claim(w, 'P570')[0]),
    profession: L(w, 'P106').slice(0, 2).join(', ') || null,
    lat: coord?.latitude ?? null,
    lng: coord?.longitude ?? null,
    address: claim(w, 'P6375')[0]?.text ?? null,
  });
}
for (const r of [...routed.festival, ...routed.person, ...routed.venue]) r.extract = extractFor(r);

// ---------------------------------------------------------------------------
// Plan against what exists
// ---------------------------------------------------------------------------

const festivals = await sql(
  'select id, name, slug, city, country from public.festivals where merged_into_id is null',
);
const festByName = new Map(festivals.map((f) => [nameKey(f.name), f]));
const festBySlug = new Map(festivals.map((f) => [f.slug, f]));
for (const [n, slug] of FESTIVAL_SAME) {
  if (!festBySlug.has(slug)) throw new Error(`FESTIVAL_SAME target missing: ${slug}`);
  festByName.set(nameKey(n), festBySlug.get(slug));
}
// A Pride named after its city is the city's one existing Pride when there is
// exactly one ("Madrid Pride" = "Orgullo de Madrid"); two or more is ambiguous.
const PRIDE_RE = /pride|csd|orgullo|parade|parada|march|marcha|fiert|diversi/i;
const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
function prideInCity(f) {
  if (festivalType(f) !== 'pride' || !f.place || !f.country) return null;
  const city = fold(f.place);
  if (!fold(f.label).includes(city)) return null;
  // A trans, dyke or lesbian march is its own event beside the city's Pride.
  if (/trans|dyke|lesb/i.test(f.label)) return null;
  const hits = festivals.filter(
    (x) =>
      PRIDE_RE.test(x.name) &&
      (x.country ?? '').toUpperCase() === f.country.code &&
      (fold(x.city) === city || fold(x.name).includes(city)),
  );
  return hits.length === 1 ? hits[0] : null;
}
for (const f of routed.festival) {
  if (festByName.has(nameKey(f.label))) continue;
  const hit = prideInCity(f);
  if (hit) festByName.set(nameKey(f.label), { ...hit, matchedBy: f.label });
}
const persons = await sql(
  'select wikidata_qid from public.personalities where wikidata_qid is not null',
);
const personQids = new Set(persons.map((p) => p.wikidata_qid));
const venueSeen = await sql(
  `select source_entity_id from public.ingestion_staging where source_name = ${q(SOURCE_NAME)} and target_table = 'venues'`,
);
const venueStaged = new Set(venueSeen.map((v) => v.source_entity_id));

const plan = {
  festivalNew: routed.festival.filter((f) => !festByName.has(nameKey(f.label))),
  festivalExisting: routed.festival.filter((f) => festByName.has(nameKey(f.label))),
  festivalByCity: routed.festival.filter((f) => festByName.get(nameKey(f.label))?.matchedBy),
  personNew: routed.person.filter((p) => !p.qid || !personQids.has(p.qid)),
  personExisting: routed.person.filter((p) => p.qid && personQids.has(p.qid)),
  venueNew: routed.venue.filter((v) => !venueStaged.has(v.qid ?? v.titles[0])),
};

console.log(
  `\n${APPLY ? 'APPLY' : 'DRY RUN'} — Wikipedia LGBTQ trees -> festivals / personalities / venues\n`,
);
console.log(
  `  festivals      new ${plan.festivalNew.length}, already present ${plan.festivalExisting.length}`,
);
console.log(
  `  personalities  new ${plan.personNew.length}, already present ${plan.personExisting.length}`,
);
const isDefunct = (v) =>
  Boolean(v.dissolved) || v.skippedVia.some((c) => /Defunct|disparu/i.test(c));
console.log(
  `  venues         to stage ${plan.venueNew.length} (defunct ${plan.venueNew.filter(isDefunct).length})`,
);
if (LIST) {
  console.log('\n  festival matched by city:');
  for (const f of plan.festivalByCity)
    console.log(`    = ${f.label} -> ${festByName.get(nameKey(f.label)).name}`);
  for (const [k, rows] of Object.entries({
    festival: plan.festivalNew,
    person: plan.personNew,
    venue: plan.venueNew,
  })) {
    console.log(`\n  ${k}:`);
    for (const r of rows)
      console.log(
        `    + ${r.label} [${k === 'festival' ? festivalType(r) : k === 'venue' ? venueCategory(r) : (r.profession ?? '')}] ${r.country?.name ?? '-'} :: ${(r.p31Labels ?? []).join(', ')}${r.skippedVia.length ? ` :: via ${r.skippedVia[0].replace(/^[^:]+:/, '')}` : ''}`,
      );
  }
}
if (!APPLY) {
  console.log('\nDry run. Nothing written. Re-run with --apply.\n');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

function slugify(s) {
  return (
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'festival'
  );
}

// Festivals: no staging path exists for this table, so a direct, guarded insert.
const takenFest = new Set(festivals.map((f) => f.slug));
let festInserted = 0;
for (const f of plan.festivalNew) {
  let slug = slugify(f.label);
  if (slug === 'festival' && f.qid) slug = `festival-${f.qid.toLowerCase()}`;
  let n = 2;
  const base = slug;
  while (takenFest.has(slug)) slug = `${base}-${n++}`;
  takenFest.add(slug);
  const description = f.extract.en ?? null;
  const r = await sql(`
    insert into public.festivals (name, slug, description, festival_type, country, country_id, city,
      website, is_recurring, recurrence_pattern, listed, unlisted_reason)
    values (${q(f.label)}, ${q(slug)}, ${q(description)}, ${q(festivalType(f))},
      ${q(f.country?.code ?? null)}, ${f.country ? `${q(f.country.id)}::uuid` : 'null'}, ${q(f.place)},
      ${q(f.website)}, ${f.dissolved ? 'false' : 'true'}, ${f.dissolved ? 'null' : "'annual'"},
      true, null)
    on conflict do nothing
    returning id`);
  festInserted += r.length;
}

// An existing festival only gains what it lacks.
let festFilled = 0;
for (const f of plan.festivalExisting) {
  const target = festByName.get(nameKey(f.label));
  const r = await sql(`
    update public.festivals set
      description = coalesce(description, ${q(f.extract.en ?? null)}),
      website = coalesce(website, ${q(f.website)}),
      country_id = coalesce(country_id, ${f.country ? `${q(f.country.id)}::uuid` : 'null'})
    where id = ${q(target.id)}::uuid
      and (description is null or website is null or country_id is null)
    returning 1`);
  festFilled += r.length;
}

// Personalities and venues go through ingestion_staging, so dedup, validation
// and the commit RPCs run exactly as for every other source.
async function stage(rows, targetTable, entityType, toNorm) {
  let staged = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const json = JSON.stringify(rows.slice(i, i + 50).map(toNorm));
    if (json.includes('$WPJ$')) throw new Error('payload contains the dollar-quote tag');
    const r = await sql(`
      insert into public.ingestion_staging
        (raw_data, normalized_data, target_table, entity_type, source_type, source_name,
         source_entity_id, payload_hash, idempotency_key,
         ai_validation_status, dedup_status, enrichment_status, review_status, disposition)
      select jsonb_build_object('source', 'wikipedia', 'url', n->'metadata'->>'url'), n,
        ${q(targetTable)}, ${q(entityType)}, 'api', ${q(SOURCE_NAME)},
        n->>'sourceId', encode(extensions.digest(n::text, 'sha256'), 'hex'),
        encode(extensions.digest(${q(`${SOURCE_NAME}:${targetTable}:`)} || (n->>'sourceId'), 'sha256'), 'hex'),
        'pending', 'pending', 'pending', 'auto', 'pending'
      from jsonb_array_elements($WPJ$${json}$WPJ$::jsonb) as n
      on conflict do nothing
      returning 1`);
    staged += r.length;
    // A row the pipeline has not picked up yet takes the current payload, so a
    // fixed extract (or any other correction) reaches rows staged earlier.
    await sql(`
      update public.ingestion_staging s set normalized_data = n,
        payload_hash = encode(extensions.digest(n::text, 'sha256'), 'hex')
      from jsonb_array_elements($WPJ$${json}$WPJ$::jsonb) as n
      where s.source_name = ${q(SOURCE_NAME)} and s.target_table = ${q(targetTable)}
        and s.source_entity_id = n->>'sourceId' and s.target_record_id is null
        and s.ai_validation_status = 'pending' and s.normalized_data is distinct from n`);
  }
  return staged;
}
const clean = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const wpUrl = (r) =>
  r.enwikiTitle
    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(r.enwikiTitle.replace(/ /g, '_'))}`
    : `https://${r.langs[0]}.wikipedia.org/wiki/${encodeURIComponent(r.titles[0].replace(/ /g, '_'))}`;

const personsStaged = await stage(plan.personNew, 'personalities', 'personality', (p) =>
  clean({
    sourceId: p.qid ?? `${p.langs[0]}:${p.titles[0]}`,
    name: p.label,
    bio: p.extract.en ?? null,
    description_i18n: p.extract.en ? null : p.extract,
    profession: p.profession,
    birth_date: p.birth,
    death_date: p.death,
    is_living: p.death ? false : null,
    wikidata_qid: p.qid,
    wikipedia_url: wpUrl(p),
    external_ids: p.qid ? { wikidata: p.qid } : null,
    nationality: p.country?.name ?? null,
    lgbti_connection: 'unclear',
    visibility: 'draft',
    verification_status: 'pending',
    metadata: { data_source: 'wikipedia', url: wpUrl(p), via: p.skippedVia },
  }),
);

const venuesStaged = await stage(plan.venueNew, 'venues', 'venue', (v) =>
  clean({
    entityType: 'venue',
    sourceId: v.qid ?? `${v.langs[0]}:${v.titles[0]}`,
    sourceName: SOURCE_NAME,
    name: v.label,
    description: v.extract.en ?? undefined,
    category: venueCategory(v),
    location: clean({
      address: v.address,
      city: v.place,
      country: v.country?.code ?? undefined,
      lat: v.lat ?? undefined,
      lng: v.lng ?? undefined,
    }),
    contacts: v.website ? { website: v.website } : undefined,
    tags: ['queer-friendly'],
    metadata: clean({
      data_source: 'wikipedia',
      url: wpUrl(v),
      wikidata_qid: v.qid,
      founded: v.founded,
      closed: v.dissolved,
      defunct: Boolean(v.dissolved) || v.skippedVia.some((c) => /Defunct|disparu/i.test(c)),
      via: v.skippedVia,
      description_i18n: v.extract.en ? null : v.extract,
    }),
  }),
);

console.log(
  `\nDone. festivals inserted=${festInserted} filled=${festFilled} personalities staged=${personsStaged} venues staged=${venuesStaged}\n`,
);
