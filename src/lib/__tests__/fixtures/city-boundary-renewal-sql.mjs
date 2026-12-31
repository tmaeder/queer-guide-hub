import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { syntheticManifest } from '../../../../supabase/functions/city-boundary-receipt-renewal/renewal-test-fixtures.mjs';
const db = new PGlite();
const allDDL = fs.readFileSync(
    new URL(
      '../../../../supabase/migrations/99991798647290_city_boundary_receipt_renewal.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  marker = '-- Proposed private daily run receipt',
  split = allDDL.indexOf(marker),
  ddl = allDDL.slice(0, split),
  jobDDL = allDDL.slice(split),
  manifest = syntheticManifest(
    JSON.parse(
      fs.readFileSync(
        new URL(
          '../../../../supabase/functions/city-boundary-receipt-renewal/manifest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA api_private; CREATE SCHEMA auth; CREATE SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
CREATE FUNCTION api_private.assert_jev_internal() RETURNS void LANGUAGE plpgsql AS $$BEGIN IF nullif(current_setting('request.jwt.claims',true),'') IS NOT NULL AND coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')<>'service_role' THEN RAISE EXCEPTION 'Service actor required';END IF;END$$;
CREATE FUNCTION extensions.st_makepoint(float8,float8) RETURNS text LANGUAGE sql AS $$ SELECT $1::text||','||$2::text $$;
CREATE FUNCTION extensions.st_setsrid(text,integer) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
CREATE TABLE public.test_polygon(polygon_country text,region_code text);
CREATE FUNCTION public.city_region_polygon_lookup(text,text,OUT polygon_country text,OUT region_code text) RETURNS record LANGUAGE sql STABLE AS $$ SELECT polygon_country,region_code FROM public.test_polygon LIMIT 1 $$;
CREATE TABLE public.cities(id uuid,country_id uuid,region_code text,latitude numeric,longitude numeric,seo_indexable boolean,duplicate_of_id uuid,shell_status text,field_provenance jsonb);
CREATE TABLE public.countries(id uuid,code text);
CREATE TABLE public.admin_review_cases(id uuid,fingerprint text,active boolean,family text,review_member_count int,review_queue_type text,item jsonb,created_at timestamptz);
CREATE TABLE public.admin_review_decisions(id bigint,item_id uuid,queue_key text,actor_kind text,actor_id uuid,decision text,decided_at timestamptz);
CREATE TABLE public.geo_boundaries(boundary_kind text,source text,source_version text,source_sha256 text,loaded_at timestamptz);
INSERT INTO public.geo_boundaries SELECT 'admin1','natural_earth','v5.1.2','22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5','2026-09-05T14:33:12Z' FROM generate_series(1,4596);
`);
// Test exact DDL/functions. Production patch anchor separately tested against real captured body.
await db.exec(ddl.split('-- Exact once patch')[0]);
const ct = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  actor = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
  newid = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const now = new Date().toISOString(),
  future = new Date(Date.now() + 3600000).toISOString(),
  prior = new Date(Date.now() - 3600000).toISOString(),
  created = '2026-12-30T03:23:00Z';
const urls = {
  'swisstopo.swissboundaries3d': 'https://docs.geo.admin.ch/access-data/identify-features.html',
  'BKG VG250 WFS':
    'https://gdz.bkg.bund.de/index.php/default/wfs-verwaltungsgebiete-1-250-000-stand-01-01-wfs-vg250.html',
  'PDOK/Kadaster BRK province': 'https://api.pdok.nl/kadaster/brk-bestuurlijke-gebieden/ogc/v1/api',
};
async function seed(r) {
  await db.exec(
    'TRUNCATE cities,countries,admin_review_cases,admin_review_decisions,test_polygon,api_private.city_boundary_review_receipts,api_private.city_boundary_source_observations,api_private.city_boundary_receipt_invalidations',
  );
  await db.query('INSERT INTO countries VALUES($1,$2)', [ct, r.country]);
  await db.query("INSERT INTO cities VALUES($1,$2,$3,$4,$5,true,NULL,'real','{}')", [
    r.cityId,
    ct,
    r.region,
    r.lat,
    r.lon,
  ]);
  await db.query('INSERT INTO test_polygon VALUES($1,$2)', [r.polygonCountry, r.polygonRegion]);
  const item = {
    id: r.nativeId,
    entity_id: r.cityId,
    entity_table: 'cities',
    content_type: 'city',
    meta: {
      review_type: 'city_link_conflict',
      details: {
        restricted: false,
        evidence: r.nativeEvidence,
        reason: r.nativeReason,
        linked_region: r.region,
        expected_region: r.expectedRegion,
      },
    },
  };
  await db.query(
    "INSERT INTO admin_review_cases VALUES($1,$2,false,'record',1,'general-review',$3,$4)",
    [r.caseId, r.caseFingerprint, JSON.stringify(item), created],
  );
  await db.query(
    "INSERT INTO admin_review_decisions VALUES($1,$2,'general-review','staff',$3,'reject',$4)",
    [r.decisionId, r.nativeId, actor, r.decisionAt],
  );
  await db.query(
    'SELECT api_private.record_city_boundary_source_observation($1,$2,$3,$4,$5,true)',
    [r.provider, r.edition, prior, future, urls[r.provider]],
  );
}
async function admit(r, override = {}) {
  const x = { ...r, ...override };
  return db.query(
    'SELECT api_private.admit_city_boundary_review_receipt($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
    [
      x.cityId,
      x.caseId,
      x.caseFingerprint,
      x.decisionId,
      x.country,
      x.region,
      x.lat,
      x.lon,
      x.provider,
      x.edition,
      x.feature,
      x.sourceUrl,
      x.responseSha256,
      prior,
      future,
    ],
  );
}
async function match(r, over = {}) {
  const x = {
    kind: 'city',
    linked: r.cityId,
    issue: r.nativeReason,
    expected: r.expectedRegion,
    restricted: false,
    evidence: r.nativeEvidence,
    now,
    ...over,
  };
  return (
    await db.query(
      'SELECT api_private.city_boundary_receipt_matches($1,$2,$3,$4,$5,$6,$7,$8) AS skip',
      [x.kind, r.cityId, x.linked, x.issue, x.expected, x.restricted, x.evidence, x.now],
    )
  ).rows[0].skip;
}
let n = 0;
for (const r of manifest) {
  await seed(r);
  await admit(r);
  assert.equal(await match(r), true, r.name);
  n++;
}
const r = manifest[0];
await seed(r);
await admit(r);
const mutations = [
  ['point', 'UPDATE cities SET latitude=latitude+0.000001'],
  ['country', "UPDATE countries SET code='XX'"],
  ['region', "UPDATE cities SET region_code='XX-X'"],
  ['nonindexable', 'UPDATE cities SET seo_indexable=false'],
  ['duplicate', "UPDATE cities SET duplicate_of_id='" + newid + "'"],
  ['ghost', "UPDATE cities SET shell_status='ghost'"],
  [
    'reference-only',
    'UPDATE cities SET field_provenance=\'{"city_place_audit":{"status":"reference_only"}}\'',
  ],
  ['grouped', 'UPDATE admin_review_cases SET review_member_count=2'],
  ['reopen', 'UPDATE admin_review_cases SET active=true'],
  ['fingerprint', "UPDATE admin_review_cases SET fingerprint='changed'"],
  ['approve', "UPDATE admin_review_decisions SET decision='approve'"],
  ['system actor', "UPDATE admin_review_decisions SET actor_kind='system'"],
  ['actor missing', 'UPDATE admin_review_decisions SET actor_id=NULL'],
  ['decision missing', 'DELETE FROM admin_review_decisions'],
  [
    'newer decision',
    "INSERT INTO admin_review_decisions SELECT id+1,item_id,queue_key,actor_kind,actor_id,'reopen',decided_at+interval '1 second' FROM admin_review_decisions",
  ],
  [
    'newer case',
    "INSERT INTO admin_review_cases SELECT '" +
      newid +
      "'::uuid,fingerprint,true,family,review_member_count,review_queue_type,item,created_at+interval '1 second' FROM admin_review_cases",
  ],
  ['detector reload', "UPDATE geo_boundaries SET loaded_at='2026-12-30T07:59:00Z'"],
  ['detector edition', "UPDATE geo_boundaries SET source_version='next'"],
  [
    'detector count',
    'DELETE FROM geo_boundaries WHERE ctid=(SELECT ctid FROM geo_boundaries LIMIT 1)',
  ],
  [
    'unknown official edition',
    'UPDATE api_private.city_boundary_source_observations SET verified=false',
  ],
  [
    'new official edition',
    "UPDATE api_private.city_boundary_source_observations SET edition='next'",
  ],
  [
    'expired official source',
    "UPDATE api_private.city_boundary_source_observations SET valid_until=checked_at+interval '1 minute'",
  ],
];
for (const [name, change] of mutations) {
  await db.exec('BEGIN');
  await db.exec(change);
  assert.equal(await match(r), false, name);
  await db.exec('ROLLBACK');
  n++;
}
for (const x of [
  { kind: 'venue' },
  { linked: newid },
  { issue: 'distant city' },
  { expected: 'XX' },
  { restricted: true },
  { evidence: 'wrong' },
  { now: new Date(Date.now() + 7200000).toISOString() },
]) {
  assert.equal(await match(r, x), false);
  n++;
}
await db.exec('BEGIN');
await db.query('SELECT api_private.invalidate_city_boundary_receipt($1,$2,$3,$4)', [
  r.cityId,
  r.provider,
  now,
  'contradictory',
]);
assert.equal(await match(r), false, 'new invalidation');
await db.exec('ROLLBACK');
n++;
// Actual grants: anonymous/authenticated cannot reach any writer, service can only execute typed writers.
for (const role of ['anon', 'authenticated', 'service_role']) {
  const q = (
    await db.query(
      "SELECT has_table_privilege($1,'api_private.city_boundary_review_receipts','INSERT') table_write,has_function_privilege($1,'api_private.city_boundary_receipt_matches(text,uuid,uuid,text,text,boolean,text,timestamptz)','EXECUTE') predicate_exec,has_function_privilege($1,'api_private.admit_city_boundary_review_receipt(uuid,uuid,text,bigint,text,text,numeric,numeric,text,text,text,text,text,timestamptz,timestamptz)','EXECUTE') admission_exec",
      [role],
    )
  ).rows[0];
  assert.equal(q.table_write, false);
  assert.equal(q.predicate_exec, false);
  assert.equal(q.admission_exec, role === 'service_role');
  n++;
}
await seed(r);
await assert.rejects(admit(r, { lat: '0' }));
assert.equal(await match(r), false);
n++;
await seed(r);
await assert.rejects(admit(r, { sourceUrl: 'https://evil.example.org' }));
assert.equal(await match(r), false);
n++;
await seed(r);
await db.exec('SET request.jwt.claims=\'{"role":"authenticated"}\'');
await assert.rejects(admit(r));
await db.exec('RESET request.jwt.claims');
n++;
await seed(r);
await db.exec("SET test.actor='" + actor + "'");
await assert.rejects(admit(r));
await db.exec('RESET test.actor');
n++;
await seed(r);
await db.exec("UPDATE admin_review_decisions SET decision='approve'");
await assert.rejects(admit(r));
assert.equal(
  (await db.query('SELECT count(*) n FROM api_private.city_boundary_review_receipts')).rows[0].n,
  0,
);
n++;
await seed(r);
await admit(r);
await assert.rejects(admit(r), /replay|stale/);
n++;
const fresh = new Date(Date.parse(prior) + 1000).toISOString();
await db.query(
  'SELECT api_private.admit_city_boundary_review_receipt($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
  [
    r.cityId,
    r.caseId,
    r.caseFingerprint,
    r.decisionId,
    r.country,
    r.region,
    r.lat,
    r.lon,
    r.provider,
    r.edition,
    r.feature,
    r.sourceUrl,
    r.responseSha256,
    fresh,
    future,
  ],
);
assert.equal(await match(r), true);
n++;
const storeText = fs.readFileSync(
    new URL(
      '../../../../supabase/functions/city-boundary-receipt-renewal/renewal-store.mjs',
      import.meta.url,
    ),
    'utf8',
  ),
  start = storeText.indexOf('SELECT c.id::text "cityId"'),
  end = storeText.indexOf('`.then(rows=>', start);
assert(start >= 0 && end > start);
const readSQL = storeText.slice(start, end).replace('${ids}', '$1');
const snapshot = (await db.query(readSQL, ['{' + r.cityId + '}'])).rows[0];
assert.equal(snapshot.cityId, r.cityId);
assert.equal(snapshot.nativeStatus, 'rejected');
assert.equal(snapshot.nativeEvidence, r.nativeEvidence);
assert.equal(Number(snapshot.decisionId), r.decisionId);
assert.equal(snapshot.receiptEdition, r.edition);
n++;
await db.exec(jobDDL);
const claim = (await db.query('SELECT api_private.claim_city_boundary_renewal() claimed')).rows[0]
  .claimed;
if (new Date().getUTCHours() !== 2) {
  assert.equal(claim, false);
  n++;
} else {
  assert.equal(claim, true);
  assert.equal(
    (await db.query('SELECT api_private.claim_city_boundary_renewal() claimed')).rows[0].claimed,
    false,
  );
  n++;
}
assert.equal(
  (
    await db.query(
      "SELECT has_function_privilege('authenticated','api_private.claim_city_boundary_renewal()','EXECUTE') ok",
    )
  ).rows[0].ok,
  false,
);
n++;
await db.exec(
  fs.readFileSync(new URL('./city-boundary-reconcile-before.sql', import.meta.url), 'utf8'),
);
const before = (
  await db.query(
    "SELECT pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure) body",
  )
).rows[0].body;
assert.equal(
  (
    await db.query(
      "SELECT md5(pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure)) digest",
    )
  ).rows[0].digest,
  'f9c0143ef9cd4ee66d2694203f310a44',
);
assert.ok(before.includes('declare\n  f record;'));
await db.exec(before.replace('declare\n  f record;', 'declare\n  -- synthetic drift\n  f record;'));
await assert.rejects(db.exec(ddl.slice(ddl.indexOf('DO $patch$'))), /City producer changed/);
await db.exec(before);
n++;
await db.exec(ddl.slice(ddl.indexOf('DO $patch$')));
const after = (
  await db.query(
    "SELECT pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure) body",
  )
).rows[0].body;
assert.equal(after, before.replace(ddl.split('$old$')[1], ddl.split('$new$')[1]));
assert.equal(
  (
    await db.query(
      "SELECT md5(pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure)) digest",
    )
  ).rows[0].digest,
  'cdaba51511e8ef19c29074e69adbc74f',
);
n++;
// Exercise the exact composed predicate over synthetic warning/receipt contexts only.
// The existing tests above exercise actual receipt matching, role and drift separately.
const composed = ddl
  .split('$new$')[1]
  .replace('public.review_queue', 'review_fixture')
  .replace('api_private.distance_postal_context(s.kind,s.entity)', 's.current_context')
  .replace(
    'api_private.city_boundary_receipt_matches(s.kind,s.entity,s.linked,s.issue,s.expected,s.restricted,s.evidence,transaction_timestamp())',
    's.receipt_matches',
  )
  .trim()
  .replace(/;$/, '');
assert.equal(composed.includes('api_private.'), false);
const selected = (
  await db.query(`
    with candidate(scenario,kind,entity,evidence,current_context,receipt_matches) as (values
      ('no-row','city','1','proof','fresh',false),
      ('legacy-row','city','2','proof','fresh',false),
      ('current-postal','city','3','proof','fresh',false),
      ('stale-postal','city','4','proof','fresh',false),
      ('stale-postal-receipt','city','5','proof','fresh',true),
      ('no-row-receipt','city','6','proof','fresh',true),
      ('auto-closed','city','7','proof','fresh',false),
      ('wrong-evidence','city','8','proof','fresh',false),
      ('missing-live-context','city','9','proof',null,false)),
    review_fixture(entity_type,entity_id,review_type,details) as (values
      ('city','2','city_link_conflict','{"evidence":"proof"}'::jsonb),
      ('city','3','city_link_conflict','{"evidence":"proof","postal_context_v1":"fresh"}'::jsonb),
      ('city','4','city_link_conflict','{"evidence":"proof","postal_context_v1":"old"}'::jsonb),
      ('city','5','city_link_conflict','{"evidence":"proof","postal_context_v1":"old"}'::jsonb),
      ('city','7','city_link_conflict','{"evidence":"proof","auto_closed":true}'::jsonb),
      ('city','8','city_link_conflict','{"evidence":"different","postal_context_v1":"fresh"}'::jsonb),
      ('city','9','city_link_conflict','{"evidence":"proof","postal_context_v1":"fresh"}'::jsonb))
    select s.scenario from candidate s ${composed} order by s.scenario
  `)
).rows.map((row) => row.scenario);
assert.deepEqual(selected, [
  'auto-closed',
  'missing-live-context',
  'no-row',
  'stale-postal',
  'wrong-evidence',
]);
n++;
console.log(
  'PASS',
  n,
  'actual local PGlite schema, typed admission, producer predicate, role and drift tests',
);
await db.close();
