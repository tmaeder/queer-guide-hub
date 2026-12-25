#!/usr/bin/env node
/**
 * Import the Dialogai (Geneva) agenda — https://www.dialogai.org/agenda/ — into
 * ingestion_staging, then drain it through validate → dedup → commit.
 *
 * SOURCE  WordPress + WP Event Manager. `/wp-json/wp/v2/event_listing` lists every
 *         event (id, slug, link) but its `meta` is empty, so dates and location
 *         come from the schema.org `Event` JSON-LD each detail page renders.
 *
 * VENUES  Every location the agenda uses is a venue we already hold, so events
 *         carry that venue's own coordinates (read from `venues` by id at run
 *         time) instead of a geocode. An unknown location name is a hard error:
 *         add it to VENUES after checking the venues table, never guess.
 *         Yoqueer pages publish location "-"; their own text says the class is
 *         held at Dialogai (rue du Levant 5) unless moved outdoors on the day.
 *
 * YOQUEER is also listed by 360.ch under the title "Yoqueer", which the dedup
 *         arms would not pair with "Yoqueer – cours de yoga". Dates already in
 *         `events` are therefore skipped here rather than staged as twins.
 *
 * IDENTITY source_name 'dialogai', source_entity_id = the WP post id.
 *
 * USAGE
 *   node scripts/data-quality/import-dialogai.mjs --phase stage --dry-run
 *   node scripts/data-quality/import-dialogai.mjs --phase stage
 *   node scripts/data-quality/import-dialogai.mjs --phase drain
 */

import { execFileSync } from 'node:child_process';

const PROJECT = 'xqeacpakadqfxjxjcewc';
const SOURCE = 'dialogai';
const BASE = 'https://www.dialogai.org';
const UA = 'queer.guide-dataquality/1.0 (tmaeder@me.com)';
const TZ = 'Europe/Zurich';

const args = process.argv.slice(2);
const PHASE = args[args.indexOf('--phase') + 1] || 'stage';
const DRY = args.includes('--dry-run');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON-LD Location.name → existing venue row (checked 2026-12-25). */
const DIALOGAI = {
  id: '715b1009-6771-42c2-b6c8-c6b0ed8b0633',
  address: 'Rue du Levant 5',
  postal: '1201',
};
const VENUES = {
  '-': DIALOGAI,
  'Rue du Levant, 5': DIALOGAI,
  "Les Bains de l'Est, Genève": { id: '76911fea-e01e-4b1b-9865-260606e232ba' },
  'Cruising Canyon, Genève': { id: '8c34cfef-953f-4c6a-bc8f-0dd44d1c3882' },
  'Nathan Café': { id: '8e325ca2-ed7b-477b-9f35-fdd27143b6c4' },
  'Sauna des Avanchets': { id: '26c475e4-5f56-4338-9c1d-563e86e66965' },
};
const TYPE = { 1133: 'film', 1122: 'community', 1141: 'sports' }; // event_listing_category

const decode = (s) =>
  String(s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&rsquo;/g, '’')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();

const htmlToText = (s) =>
  decode(String(s ?? '').replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, '\n')).replace(/\n\s*\n+/g, '\n\n');

/** "2027-01-08 22:00:00" Geneva wall time → UTC ISO. */
function wallToIso(s) {
  const asUtc = new Date(String(s).replace(' ', 'T') + 'Z');
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(asUtc)
      .map((x) => [x.type, x.value]),
  );
  const back = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return new Date(asUtc.getTime() - (back - asUtc.getTime())).toISOString();
}

function token() {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT;
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8');
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token()}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0',
    },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`mgmt API ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const j = await res.json();
  return j.result ?? j;
}

async function fetchEvents() {
  const list = await (
    await fetch(`${BASE}/wp-json/wp/v2/event_listing?per_page=100`, {
      headers: { 'User-Agent': UA },
    })
  ).json();
  if (list.length >= 100) throw new Error('100+ events: add pagination');
  const out = [];
  for (const wp of list) {
    const html = await (await fetch(wp.link, { headers: { 'User-Agent': UA } })).text();
    const ld = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => {
        try {
          return JSON.parse(m[1]);
        } catch {
          return null;
        }
      })
      .find((j) => j?.['@type'] === 'Event');
    if (!ld) throw new Error(`no Event JSON-LD on ${wp.link}`);
    out.push({ wp, ld });
    await sleep(200);
  }
  return out;
}

async function phaseStage() {
  const events = await fetchEvents();
  const venueRows = await sql(
    `select id::text, address, latitude::float lat, longitude::float lng from venues where id in (${[
      ...new Set(Object.values(VENUES).map((v) => `'${v.id}'`)),
    ].join(',')})`,
  );
  const venueById = Object.fromEntries(venueRows.map((v) => [v.id, v]));
  const existingYoqueer = new Set(
    (
      await sql(
        `select start_date from events where duplicate_of_id is null and title ilike 'yoqueer%'`,
      )
    ).map((r) => new Date(r.start_date).toISOString()),
  );

  const rows = [];
  let skipped = 0;
  for (const { wp, ld } of events) {
    const locName = decode(ld.Location?.name);
    const map = VENUES[locName];
    if (!map) throw new Error(`unknown location "${locName}" on ${wp.link}`);
    const v = venueById[map.id];
    const venueName = map === DIALOGAI ? 'Dialogai' : locName.replace(/, Genève$/, '');
    const start = wallToIso(ld.startDate);
    let end = ld.endDate ? wallToIso(ld.endDate) : null;
    if (end && end <= start) end = new Date(new Date(end).getTime() + 864e5).toISOString(); // 22:00–01:00
    const title = decode(ld.name);
    if (/^yoqueer/i.test(title) && existingYoqueer.has(start)) {
      skipped++;
      continue;
    }
    const image = [ld.image].flat().find(Boolean) || null;
    rows.push({
      sourceId: String(wp.id),
      name: title,
      title,
      description: htmlToText(ld.description) || null,
      event_type: TYPE[wp.event_listing_category?.[0]] || 'community',
      start_date: start,
      end_date: end,
      dates: { start, end },
      venue_name: venueName,
      website: wp.link,
      location: {
        address: map.address || v.address || null,
        city: 'Geneva',
        postal_code: map.postal || null,
        country: 'CH',
        lat: v.lat,
        lng: v.lng,
        timezone: TZ,
      },
      images: image ? [image] : [],
      tags: ['lgbtq'],
      urls: [wp.link],
      metadata: {
        url: wp.link,
        source: SOURCE,
        wp_id: wp.id,
        venue_id: map.id,
        geo_source: 'venue:existing',
      },
    });
  }
  console.log(
    `[stage] ${events.length} fetched, ${skipped} Yoqueer dates already in events, ${rows.length} to stage`,
  );
  if (DRY) return console.log(JSON.stringify(rows.slice(0, 2), null, 2));

  const payload = JSON.stringify(rows);
  if (payload.includes('$J$')) throw new Error('payload contains $J$');
  await sql(`
insert into public.ingestion_staging
  (raw_data, normalized_data, target_table, entity_type, source_type, source_name,
   source_entity_id, payload_hash,
   ai_validation_status, dedup_status, enrichment_status, review_status, disposition)
select jsonb_build_object('source','${SOURCE}','url', n->'metadata'->>'url'),
  n, 'events', 'event', '${SOURCE}', '${SOURCE}', n->>'sourceId',
  encode(extensions.digest(n::text,'sha256'),'hex'),
  'pending','pending','pending','auto','pending'
from jsonb_array_elements($J$${payload}$J$::jsonb) n
on conflict do nothing;`);
  console.log('[stage] done');
}

const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhxZWFjcGFrYWRxZnhqeGpjZXdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTI0Mzk1MDQsImV4cCI6MjA2ODAxNTUwNH0.o38QZPRBDyi52MWrMHT2qMvByx1z_u_Ox_r5rmRBxK8';

const pending = async (pred) =>
  Number(
    (
      await sql(
        `select count(*)::int n from ingestion_staging where source_name='${SOURCE}' and disposition='pending' and ${pred}`,
      )
    )[0].n,
  );

// The stages are FIFO over a shared backlog, so an unscoped call can spend its
// batch on other sources' rows; `staging_ids` (≤10 per call) targets ours.
async function drainStage(fn, pred) {
  for (let prev = await pending(pred), stall = 0; prev > 0;) {
    const ids = (
      await sql(
        `select id::text from ingestion_staging where source_name='${SOURCE}' and disposition='pending' and ${pred}`,
      )
    ).map((r) => r.id);
    for (let i = 0; i < ids.length; i += 10) {
      const body = JSON.stringify({
        targetTable: 'events',
        entityType: 'event',
        staging_ids: ids.slice(i, i + 10),
      });
      await sql(`select net.http_post(
        url := 'https://${PROJECT}.supabase.co/functions/v1/${fn}',
        headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ${ANON_KEY}',
          'x-internal-secret', (select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),
        body := '${body}'::jsonb, timeout_milliseconds := 150000)`);
    }
    await sleep(35_000);
    const now = await pending(pred);
    console.log(`[drain] ${fn}: ${now} pending`);
    if (now >= prev && ++stall >= 2) throw new Error(`${fn} stalled at ${now}`);
    prev = now;
  }
}

async function phaseDrain() {
  await drainStage('pipeline-validate', "ai_validation_status = 'pending'");
  await drainStage(
    'pipeline-deduplicate',
    "ai_validation_status = 'approved' and dedup_status = 'pending'",
  );
  let total = 0;
  for (
    let n;
    (n = Number(
      (await sql('select count(*)::int n from public.commit_event_staging_batch(200)'))[0].n,
    ));
  )
    total += n;
  console.log(`[drain] committed ${total}`);
}

await { stage: phaseStage, drain: phaseDrain }[PHASE]();
