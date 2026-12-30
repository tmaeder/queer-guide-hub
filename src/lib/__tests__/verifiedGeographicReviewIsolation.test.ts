/** Exact historical geographic writer regression contracts in an isolated
 * in-memory database only. No application DB URL, network or scheduler.
 * Current product writers, retention and permissions are not modified here. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const root = process.cwd();
const migrations = (name: string) =>
  readFileSync(join(root, 'supabase', 'migrations', name), 'utf8');
const cabaSource = migrations('20261230121253_review_region_distance_evidence.sql');
const placeholderSource = migrations('20261230124132_verified_geographic_placeholders.sql');
const postalSource = migrations('20261230125533_verified_postal_anchors.sql');
const usSource = migrations('20261230132057_verified_us_settlements.sql');
const isolatedFixture = readFileSync(
  join(root, 'supabase', 'tests', 'isolated', 'verified_geographic_review_fixture.sql'),
  'utf8',
);

// Extract only the exact named historical definition, never run a predecessor
// migration's unrelated DML, cron setup or top-level writer invocation.
function definition(source: string, signature: string, delimiter: string) {
  const start = source.toLowerCase().indexOf('function ' + signature.toLowerCase() + '(');
  if (start < 0) throw new Error('Missing definition: ' + signature);
  const line = source.lastIndexOf('\n', start) + 1;
  const end = source.indexOf(delimiter + ';', start);
  if (end < 0 || !/^create (?:or replace )?function /i.test(source.slice(line, start + 9)))
    throw new Error('Unexpected definition boundary: ' + signature);
  return source.slice(line, end + delimiter.length + 1);
}
function workflowPatch(source: string) {
  const blocks = [...source.matchAll(/do \$patch\$[\s\S]*?\$patch\$;/gi)]
    .map((match) => match[0])
    .filter((block) =>
      block.includes("pg_get_functiondef('api_private.reconcile_review_evidence()'"),
    );
  if (blocks.length !== 1) throw new Error('Expected exactly one historical workflow patch');
  return blocks[0];
}

let db: PGlite;
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
type RecordJson = Record<string, unknown>;
async function q<T extends RecordJson = RecordJson>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}
async function one<T>(sql: string, params: unknown[] = []) {
  const rows = await q(sql, params);
  expect(rows).toHaveLength(1);
  return Object.values(rows[0])[0] as T;
}

beforeAll(async () => {
  // PGlite with no connection string or data directory creates a new, local,
  // disposable database. The tests never invoke the production wrapper.
  db = new PGlite();
  await db.exec(isolatedFixture);
  await db.exec(
    definition(
      migrations('20260414250000_venue_data_ops_foundation.sql'),
      'public.haversine_m',
      '$$',
    ),
  );
  await db.exec(
    definition(
      migrations('99991798482100_city_link_preserve_conflicting_source_state.sql'),
      'api_private.city_link_state_receipt_conflicts',
      '$fn$',
    ),
  );
  await db.exec(
    definition(
      migrations('99991798491664_review_city_region_receipts.sql'),
      'api_private.reconcile_review_evidence',
      '$run$',
    ),
  );
  await db.exec(workflowPatch(migrations('20261230080518_geographic_evidence_review.sql')));
  await db.exec(workflowPatch(migrations('20261230081939_geo_source_groups.sql')));
  // These exact current historical files contain the writer definitions,
  // revocations and guarded wrapper patches only. No actual dataset or jobs.
  for (const source of [cabaSource, placeholderSource, postalSource, usSource]) {
    await db.exec(source);
  }
  await db.exec(
    definition(
      migrations('20260721142738_review_queue_retention.sql'),
      'public.run_review_queue_retention',
      '$$',
    ),
  );
  await db.exec(migrations('20261230130316_preserve_geographic_review_decisions.sql'));
  await db.exec(migrations('99991798623023_directory_review_retention.sql'));
}, 60_000);
afterAll(async () => {
  await db?.close();
});

async function isolated(run: () => Promise<void>) {
  await db.exec('begin');
  try {
    await run();
  } finally {
    await db.exec('rollback');
  }
}
const country = async (n: number, cc: string) => {
  await q('insert into public.countries values($1,$2)', [id(n), cc]);
};
async function city(
  n: number,
  countryId: number,
  name: string,
  region: string,
  state: string,
  lat: number,
  lng: number,
  postal: string[] = [],
  geonames: number | null = null,
) {
  await q(
    `insert into public.cities(id,country_id,name,region_code,region_name,latitude,longitude,postal_codes,geonames_id)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id(n), id(countryId), name, region, state, lat, lng, postal, geonames],
  );
}
async function venue(
  n: number,
  cityId: number,
  label: string,
  street: string,
  pc: string,
  lat: number | null,
  lng: number | null,
  venueCity: string | null = null,
  venueState: string | null = null,
) {
  await q('select fixture.venue($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    n,
    cityId,
    label,
    street,
    pc,
    lat,
    lng,
    venueCity,
    venueState,
  ]);
}
async function receipt(
  n: number,
  sourceCity: string,
  pc: string,
  cc: string,
  lat: number | null,
  lng: number | null,
  state: string | null = null,
  street: string | null = null,
) {
  await q('select fixture.receipt($1,$2,$3,$4,$5,$6,$7,$8)', [
    n,
    sourceCity,
    pc,
    cc,
    lat,
    lng,
    state,
    street,
  ]);
}
async function review(
  n: number,
  kind: 'venue' | 'organization',
  reason: string,
  expectedRegion: string,
  mode = 'ready',
) {
  await q('select fixture.review($1,$2,$3,$4,$5)', [n, kind, reason, expectedRegion, mode]);
}
type Case = {
  n: number;
  kind: 'venue' | 'organization';
  mode: 'ready' | 'held' | 'stale' | 'blocked';
  changes?: RecordJson;
  audit?: RecordJson;
};
async function sourceRow(c: Case) {
  const table = c.kind === 'venue' ? 'venues' : 'organizations';
  return one<RecordJson>(`select to_jsonb(t) from public.${table} t where id=$1`, [id(c.n)]);
}
async function checkWriter(fn: string, rule: string, cases: Case[]) {
  // A positive count is mandatory. Unlike the former ambient-production-row
  // tests, missing fixture rows and a zero-result writer can never pass.
  const ready = cases.filter((c) => c.mode === 'ready');
  expect(ready.length).toBeGreaterThan(0);
  expect(cases.some((c) => c.mode === 'held')).toBe(true);
  expect(cases.some((c) => c.mode === 'stale')).toBe(true);
  const originals = new Map<number, RecordJson>();
  for (const c of cases) originals.set(c.n, await sourceRow(c));
  const originalQueue = new Map<number, RecordJson>();
  for (const c of cases)
    originalQueue.set(
      c.n,
      await one<RecordJson>('select to_jsonb(r) from public.review_queue r where id=$1', [
        id(c.n + 10000),
      ]),
    );
  expect(await one<number>(`select api_private.${fn}()`)).toBe(ready.length);
  for (const c of cases) {
    const before = originals.get(c.n)!;
    const after = await sourceRow(c);
    const original = originalQueue.get(c.n)!;
    const current = await one<RecordJson>(
      'select to_jsonb(r) from public.review_queue r where id=$1',
      [id(c.n + 10000)],
    );
    const audits = await q<{
      details: RecordJson;
      status: string;
      entity_type: string;
      entity_id: string;
      timely: boolean;
    }>(
      `select details,status,entity_type,entity_id,resolved_at=now() timely from public.review_queue
       where review_type='city_link_corrected' and details->>'review_id'=$1`,
      [id(c.n + 10000)],
    );
    if (c.mode === 'ready') {
      expect(c.changes && Object.keys(c.changes).length).toBeGreaterThan(0);
      expect(after).toEqual({ ...before, ...c.changes, updated_at: after.updated_at });
      // Check exact fields changed and the full before/after row remained
      // stable except for the expressly expected mutation and updated_at.
      expect(Object.entries(c.changes!).some(([k, v]) => before[k] !== v)).toBe(true);
      expect(current.status).toBe('resolved');
      expect(current.resolved_at).not.toBeNull();
      expect(current.resolved_by).toBe(original.resolved_by);
      expect(current.details).toMatchObject({ restricted: 'false', auto_closed: rule });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        status: 'resolved',
        entity_type: c.kind,
        entity_id: id(c.n),
        timely: true,
        details: {
          rule,
          review_id: id(c.n + 10000),
          evidence: (original.details as RecordJson).evidence,
          ...c.audit,
        },
      });
    } else {
      expect(after).toEqual(before);
      expect(current).toEqual(original);
      expect(audits).toHaveLength(0);
    }
  }
  expect(
    await one<number>(`select count(*)::int from public.review_queue where details->>'rule'=$1`, [
      rule,
    ]),
  ).toBe(ready.length);
  expect(await one<number>(`select api_private.${fn}()`)).toBe(0);
  expect(
    await one<number>(`select count(*)::int from public.review_queue where details->>'rule'=$1`, [
      rule,
    ]),
  ).toBe(ready.length);
}

it('preserves exact existing writer ACLs and workflow integration without invoking wrapper', async () => {
  const funcs = [
    'reconcile_caba_streets',
    'reconcile_placeholders',
    'reconcile_postal_anchors',
    'reconcile_us_place_points',
    'reconcile_foreign_centres',
  ];
  const body = await one<string>(
    "select pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure)",
  );
  for (const fn of funcs) {
    for (const role of ['anon', 'authenticated']) {
      expect(
        await one<boolean>("select has_function_privilege($1,$2,'EXECUTE')", [
          role,
          'api_private.' + fn + '()',
        ]),
      ).toBe(false);
    }
    expect(body).toContain('api_private.' + fn + '()');
  }
});

it('CABA exact segment: both venue and organization positives; hold, stale, source conflict stay pending', async () => {
  await isolated(async () => {
    // Take the original checked street/segment and org point directly from
    // the versioned source constants; these are synthetic rows, never live IDs.
    const v = cabaSource.match(/\('venue','([^']+)',(\d+),null,null\)/);
    const o = cabaSource.match(/\('organization','([^']+)',(\d+),(-?[\d.]+),(-?[\d.]+)\)/);
    expect(v).not.toBeNull();
    expect(o).not.toBeNull();
    const [, street, segment] = v!;
    const [, orgStreet, orgSegment, lat, lng] = o!;
    await country(1, 'AR');
    await city(
      1,
      1,
      'Buenos Aires',
      'AR-C',
      'Autonomous City of Buenos Aires',
      -34.6,
      -58.38,
      [],
      3435910,
    );
    const cases: Case[] = [];
    for (const [n, mode] of [
      [101, 'ready'],
      [102, 'held'],
      [103, 'stale'],
      [104, 'blocked'],
    ] as const) {
      await venue(
        n,
        1,
        'Synthetic CABA venue',
        street,
        '1089',
        null,
        null,
        'Buenos Aires',
        'Buenos Aires',
      );
      await receipt(
        n,
        'Buenos Aires',
        '1089',
        'AR',
        null,
        null,
        mode === 'blocked' ? 'AR-B' : null,
      );
      await review(n, 'venue', 'region conflict', 'AR-B', mode);
      cases.push({
        n,
        kind: 'venue',
        mode,
        changes: { state: 'Autonomous City of Buenos Aires' },
        audit: {
          segment: Number(segment),
          state: 'Autonomous City of Buenos Aires',
          previous_city_id: id(1),
          city_id: id(1),
        },
      });
    }
    // Source-backed organization uses a verified public venue link and its
    // own exact prechecked point; the primary venue is not changed.
    for (const [n, mode] of [
      [105, 'ready'],
      [106, 'held'],
      [107, 'stale'],
    ] as const) {
      await venue(
        n + 1000,
        1,
        'Synthetic primary venue',
        'Synthetic linked address',
        '1089',
        Number(lat),
        Number(lng),
        'Buenos Aires',
        'Autonomous City of Buenos Aires',
      );
      await receipt(n + 1000, 'Buenos Aires', '1089', 'AR', Number(lat), Number(lng), 'AR-C');
      await q(
        `insert into public.organizations(id,name,city_id,country_id,city_raw,state,address,latitude,longitude,primary_venue_id)
        values($1,'Synthetic CABA organization',$2,$2,'Buenos Aires','Buenos Aires',$3,$4,$5,$6)`,
        [id(n), id(1), orgStreet, lat, lng, id(n + 1000)],
      );
      await review(n, 'organization', 'region conflict', 'AR-B', mode);
      cases.push({
        n,
        kind: 'organization',
        mode,
        changes: { state: 'Autonomous City of Buenos Aires' },
        audit: {
          segment: Number(orgSegment),
          state: 'Autonomous City of Buenos Aires',
          previous_city_id: id(1),
          city_id: id(1),
        },
      });
    }
    await checkWriter('reconcile_caba_streets', 'caba_street_v1', cases);
  });
});

it('regional placeholder pins: Bilbao and Taichung positives, manual hold and stale guards', async () => {
  await isolated(async () => {
    await country(2, 'ES');
    await city(2, 2, 'Bilbao', 'ES-PV', 'Basque Country', 43.263, -2.934);
    await country(3, 'TW');
    await city(3, 3, 'Taichung', 'TW-TXG', 'Taichung', 24.14, 120.67);
    const cases: Case[] = [];
    for (const [n, mode, c, cc, label, lat, lng, region] of [
      [201, 'ready', 2, 'ES', 'Bilbao', 42.9911816, -2.5543023, 'ES-PV'],
      [202, 'held', 2, 'ES', 'Bilbao', 42.9911816, -2.5543023, 'ES-PV'],
      [203, 'blocked', 2, 'ES', 'Bilbao', 42.9911816, -2.5543023, 'ES-PV'],
      [204, 'ready', 3, 'TW', 'Taichung', 24.2332076, 120.9417368, 'TW-TXG'],
      [205, 'stale', 3, 'TW', 'Taichung', 24.2332076, 120.9417368, 'TW-TXG'],
    ] as const) {
      await venue(
        n,
        c,
        'Synthetic placeholder fixture',
        `12 Synthetic street, ${label}, Fixture`,
        '00000',
        lat,
        lng,
      );
      if (mode !== 'blocked') await receipt(n, label, '00000', cc, lat, lng);
      await review(n, 'venue', 'distant city', region, mode);
      cases.push({
        n,
        kind: 'venue',
        mode,
        changes: { latitude: null, longitude: null, geocode_attempted: true },
        audit: {
          city_id: id(c),
          previous_latitude: lat,
          previous_longitude: lng,
          previous_geocode_attempted: false,
        },
      });
    }
    await checkWriter('reconcile_placeholders', 'regional_placeholder_v1', cases);
  });
});

it('postal districts: Japanese and Italian relinks with exact receipt, holds, stale and linked-event guards', async () => {
  await isolated(async () => {
    await country(4, 'JP');
    await city(4, 4, 'Fukuoka', 'JP-40', 'Fukuoka', 33.59, 130.4);
    await city(5, 4, 'Kitakyushu', 'JP-40', 'Kitakyushu', 33.88, 130.88);
    await country(6, 'IT');
    await city(6, 6, 'Milan', 'IT-25', 'Lombardy', 45.46, 9.18);
    await city(7, 6, 'Novara', 'IT-21', 'Piedmont', 45.445, 8.62);
    const cases: Case[] = [];
    for (const [n, mode, c, t, cc, target, region, state, pc, street, lat, lng] of [
      [
        301,
        'ready',
        4,
        5,
        'JP',
        'Kitakyushu',
        'JP-40',
        'Kitakyushu',
        '802-0081',
        '〒802-0081 福岡県北九州市小倉北区紺屋町1-2',
        33.88,
        130.88,
      ],
      [
        302,
        'held',
        4,
        5,
        'JP',
        'Kitakyushu',
        'JP-40',
        'Kitakyushu',
        '802-0081',
        '〒802-0081 福岡県北九州市小倉北区紺屋町1-2',
        33.88,
        130.88,
      ],
      [
        303,
        'ready',
        6,
        7,
        'IT',
        'Novara',
        'IT-21',
        'Piedmont',
        '28100',
        'Synthetic Lane 10, 28100 Novara',
        45.445,
        8.62,
      ],
      [
        304,
        'stale',
        6,
        7,
        'IT',
        'Novara',
        'IT-21',
        'Piedmont',
        '28100',
        'Synthetic Lane 10, 28100 Novara',
        45.445,
        8.62,
      ],
      [
        305,
        'blocked',
        6,
        7,
        'IT',
        'Novara',
        'IT-21',
        'Piedmont',
        '28100',
        'Synthetic Lane 10, 28100 Novara',
        45.445,
        8.62,
      ],
    ] as const) {
      await venue(
        n,
        c,
        'Synthetic postal fixture',
        street,
        pc,
        lat,
        lng,
        null,
        'Old fixture region',
      );
      await receipt(n, target, pc, cc, lat, lng);
      if (mode === 'blocked')
        await q('insert into public.events(id,venue_id) values($1,$2)', [id(n + 1000), id(n)]);
      await review(n, 'venue', 'distant city', region, mode);
      cases.push({
        n,
        kind: 'venue',
        mode,
        changes: { city_id: id(t), city: target, state, postal_code: pc },
        audit: { city_id: id(t), previous_city_id: id(c), city: target, state, postcode: pc },
      });
    }
    await checkWriter('reconcile_postal_anchors', 'postal_anchor_v1', cases);
  });
});

it('foreign-centre pins keep the verified city and street; hold, stale, duplicate receipt remain pending', async () => {
  await isolated(async () => {
    await country(8, 'CA');
    await city(8, 8, 'Laval', 'CA-QC', 'Quebec', 45.6, -73.7, ['H7X']);
    await city(9, 8, 'Synthetic foreign centre', 'CA-ON', 'Ontario', 43.65, -79.38, ['M1A']);
    const cases: Case[] = [];
    for (const [n, mode] of [
      [401, 'ready'],
      [402, 'held'],
      [403, 'stale'],
      [404, 'blocked'],
    ] as const) {
      await venue(
        n,
        8,
        'Synthetic foreign centre fixture',
        '12 Synthetic Avenue, Laval',
        'H7X',
        43.65,
        -79.38,
        'Laval',
        'Quebec',
      );
      await receipt(n, 'Laval', 'H7X', 'CA', 45.6, -73.7);
      if (mode === 'blocked') await receipt(n, 'Laval', 'H7X', 'CA', 45.6, -73.7);
      await review(n, 'venue', 'distant city', 'CA-QC', mode);
      cases.push({
        n,
        kind: 'venue',
        mode,
        changes: { latitude: null, longitude: null, geocode_attempted: true },
        audit: {
          city_id: id(8),
          foreign_centre: id(9),
          previous_latitude: 43.65,
          previous_longitude: -79.38,
          previous_geocode_attempted: false,
        },
      });
    }
    await checkWriter('reconcile_foreign_centres', 'foreign_centre_v1', cases);
  });
});

it('US verified settlement: exact existing public-source constant, positive relink and hold/stale/receipt proof', async () => {
  await isolated(async () => {
    // Exact checked source tuple already embedded in authorized historical
    // SQL; no real entity is accessed. Synthetic IDs contain no source row.
    const tuple = usSource.match(
      /\('Southfield','([^']+)','([^']+)',(-?[\d.]+),(-?[\d.]+),'([^']+)','([^']+)','([^']+)','([^']+)','([^']+)'\)/,
    );
    expect(tuple).not.toBeNull();
    const [, label, street, lat, lng, target, region, pc, geoid, url] = tuple!;
    await country(10, 'US');
    await city(10, 10, 'Southfield', 'US-MI', 'Michigan', 42.47, -83.23);
    await city(11, 10, target, region, 'Indiana', Number(lat), Number(lng));
    const cases: Case[] = [];
    for (const [n, mode] of [
      [501, 'ready'],
      [502, 'held'],
      [503, 'stale'],
      [504, 'blocked'],
    ] as const) {
      await venue(n, 10, label, street, '99999', Number(lat), Number(lng), 'Detroit', 'Michigan');
      await receipt(
        n,
        target,
        pc,
        'US',
        Number(lat),
        Number(lng),
        null,
        mode === 'blocked' ? 'Conflicting synthetic address' : null,
      );
      await review(n, 'venue', 'distant city', region, mode);
      cases.push({
        n,
        kind: 'venue',
        mode,
        changes: { city_id: id(11), city: target, state: 'Indiana', postal_code: pc },
        audit: {
          geoid,
          source: url,
          previous_city_id: id(10),
          city_id: id(11),
          city: target,
          state: 'Indiana',
          postcode: pc,
        },
      });
    }
    await checkWriter('reconcile_us_place_points', 'us_place_point_v1', cases);
  });
});

it('retention preserves original seven synthetic geographic cases and isolates ingestion_staging', async () => {
  await isolated(async () => {
    await db.exec(`insert into public.review_queue(id,status,review_type,details,created_at,resolved_at) values
   (fixture.id(1),'resolved','city_link_conflict','{"evidence":"a"}',now()-interval '100 days',now()),
   (fixture.id(2),'resolved','city_link_conflict','{"evidence":"b","auto_closed":"evidence_changed"}',now(),now()),
   (fixture.id(3),'resolved','city_link_corrected','{}',now(),now()),
   (fixture.id(4),'resolved','other','{}',now(),now()),
   (fixture.id(5),'pending','city_link_conflict','{}',now(),null),
   (fixture.id(6),'resolved','city_link_conflict','{"evidence":"c"}',now()-interval '100 days',now()-interval '95 days'),
   (fixture.id(7),'rejected','city_link_conflict','{"evidence":"d"}',now(),now());
   insert into public.ingestion_staging values(fixture.id(801),'pending_review','pending'),(fixture.id(802),'approved','published');
   insert into public.review_queue(id,entity_type,entity_id,status,review_type) values
    (fixture.id(8),'ingestion_staging',fixture.id(801),'pending','other'),
    (fixture.id(9),'ingestion_staging',fixture.id(802),'pending','other');
  `);
    expect(await one<number>('select count(*)::int from public.review_queue')).toBe(9);
    const result = await one<RecordJson>('select public.run_review_queue_retention(1)');
    expect(result.deleted).toBe(4);
    expect(
      (await q<{ id: string }>('select id from public.review_queue order by id')).map((x) => x.id),
    ).toEqual([1, 3, 5, 7, 8].map(id));
    expect(await one<number>('select count(*)::int from public.ingestion_staging')).toBe(2);
    expect((await one<RecordJson>('select public.run_review_queue_retention(1)')).deleted).toBe(0);
  });
});

it('exact municipal boundary verifier: reviewed proof only, actual integration patch, no geographic reader execution', async () => {
  // The boundary reader depends on the application's PostGIS/catalogue. Do
  // NOT create or query any real city. Register its exact current predecessor
  // source in a separate in-memory database with body validation disabled,
  // apply the actual historical patch, and test the pure verifier normally.
  // This preserves the original ACL/integration assertion without pretending
  // we have synthetic preimages for versioned real-city evidence fingerprints.
  const boundaryDb = new PGlite();
  try {
    await boundaryDb.exec(`create schema api_private; create schema extensions;
      create role anon; create role authenticated; set check_function_bodies=off;`);
    const predecessor = migrations('99991798481846_city_link_mapping_groups.sql');
    await boundaryDb.exec(definition(predecessor, 'api_private.city_link_conflicts', '$audit$'));
    await boundaryDb.exec(
      'revoke all on function api_private.city_link_conflicts() from public,anon,authenticated',
    );
    const previousPatch = migrations(
      '99991798482000_city_link_gaycities_source_state_ambiguity.sql',
    );
    const prior = [...previousPatch.matchAll(/do \$patch\$[\s\S]*?\$patch\$;/gi)]
      .map((match) => match[0])
      .filter((block) => block.includes("pg_get_functiondef('api_private.city_link_conflicts()'"));
    expect(prior).toHaveLength(1);
    await boundaryDb.exec(prior[0]);

    const readDefinition = async () =>
      (
        await boundaryDb.query<{ body: string }>(
          "select pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure) body",
        )
      ).rows[0].body;
    const before = await readDefinition();
    const source = migrations('20261230134139_verified_city_boundaries.sql');
    const marker =
      '-- Only registered municipal evidence for the unchanged point can overrule a coarse country polygon.';
    const fingerprint =
      "md5(concat_ws('|',c.id,k.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country))";
    const clause = 'and api_private.verified_city_boundary(c.name,' + fingerprint + ') is not true';
    expect(before.split(marker)).toHaveLength(2);
    expect(before.split(fingerprint)).toHaveLength(2);
    await boundaryDb.exec(source);
    await boundaryDb.exec('set check_function_bodies=on');
    const after = await readDefinition();
    expect(after).toBe(before.replace(marker, clause + '\n' + marker));
    expect(after.split(clause)).toHaveLength(2);

    for (const role of ['anon', 'authenticated']) {
      expect(
        (
          await boundaryDb.query<{ allowed: boolean }>(
            "select has_function_privilege($1,'api_private.verified_city_boundary(text,text)','execute') allowed",
            [role],
          )
        ).rows[0].allowed,
      ).toBe(false);
    }
    const verifier = async (label: string, proof: string | null) =>
      (
        await boundaryDb.query<{ allowed: boolean | null; emit: boolean }>(
          'select api_private.verified_city_boundary($1,$2) allowed, api_private.verified_city_boundary($1,$2) is not true emit',
          [label, proof],
        )
      ).rows[0];
    const proof = 'c4a074bb708b702d2961cc98f5c747af';
    expect(await verifier('Doboj', proof)).toEqual({ allowed: true, emit: false });
    expect(await verifier('Different city', proof)).toEqual({ allowed: false, emit: true });
    const changed = (await boundaryDb.query<{ proof: string }>('select md5($1) proof', [proof]))
      .rows[0].proof;
    expect(await verifier('Doboj', changed)).toEqual({ allowed: false, emit: true });
    expect(await verifier('Doboj', null)).toEqual({ allowed: null, emit: true });

    // All historical named municipality proofs remain exact matches; no
    // prefix, case-folding or cross-city reuse of an approved fingerprint.
    const reviewed = [...source.matchAll(/\('((?:[^']|'')*)', '([0-9a-f]{32})', '/g)].map(
      (match) => ({ label: match[1].replaceAll("''", "'"), proof: match[2] }),
    );
    expect(reviewed).toHaveLength(38);
    for (const { label, proof: exact } of reviewed) {
      expect(await verifier(label, exact)).toEqual({ allowed: true, emit: false });
      expect(await verifier(label + ' synthetic mismatch', exact)).toEqual({
        allowed: false,
        emit: true,
      });
      const other = (exact[0] === '0' ? '1' : '0') + exact.slice(1);
      expect(await verifier(label, other)).toEqual({ allowed: false, emit: true });
    }
  } finally {
    await boundaryDb.close();
  }
});
