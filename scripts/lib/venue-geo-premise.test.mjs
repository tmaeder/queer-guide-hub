import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {
  eligibleVenue,
  exactPremiseCandidate,
  requestExactPremise,
  scanSql,
  currentSql,
  writeSql,
} from './venue-geo-premise.mjs';
const id = (n) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const venue = {
  id: id(1),
  city_id: id(100),
  name: 'Example hotel',
  address: 'Avenida Example 18, Playa del Carmen',
  city: 'Playa del Carmen',
  canonical_city: 'Playa del Carmen',
  country_code: 'MX',
  city_lat: 20.629,
  city_lng: -87.073,
  street: 'Avenida Example',
  house_number: '18',
  postal_code: '77710',
  category: 'hotel',
  review_status: 'approved',
  seo_indexable: true,
  safety_gated: false,
  gated_location_private: false,
  organization_id: null,
  duplicate_of_id: null,
  closed_at: null,
  data_source: 'tripadvisor',
  latitude: null,
  longitude: null,
  snapshot: 'a'.repeat(32),
  city_snapshot: 'b'.repeat(32),
};
const feature = {
  geometry: { type: 'Point', coordinates: [-87.07, 20.63] },
  properties: {
    type: 'house',
    osm_key: 'tourism',
    osm_value: 'hotel',
    osm_type: 'W',
    osm_id: 123,
    name: 'Example hotel',
    city: 'Playa del Carmen',
    countrycode: 'MX',
    street: 'Avenida Example',
    housenumber: '18',
    postcode: '77710',
  },
};
const result = (...features) => ({ ok: true, upstream: 'komoot', data: { features } });
const mutate = (props = {}, coords = feature.geometry.coordinates) => ({
  ...feature,
  geometry: { type: 'Point', coordinates: coords },
  properties: { ...feature.properties, ...props },
});
test('only exact premises with independent matching address components and current city anchor', () => {
  assert.equal(eligibleVenue(venue), true);
  assert.deepEqual(exactPremiseCandidate(venue, result(feature)), {
    lat: 20.63,
    lng: -87.07,
    source: 'script:photon-premise-v2:komoot:W:123',
  });
  // Reproduce June 13 inland regional result, even if provider repeats the city text.
  for (const bad of [
    mutate(
      { type: 'county', osm_key: 'boundary', name: 'Quintana Roo' },
      [-89.7426971, 18.8016859],
    ),
    mutate({}, [-89.7426971, 18.8016859]),
    mutate({ type: 'city' }),
    mutate({ type: 'street' }),
    mutate({ housenumber: '19' }),
    mutate({ housenumber: null }),
    mutate({ street: 'Other street' }),
    mutate({ countrycode: 'GT' }),
    mutate({ countrycode: null }),
    mutate({ city: 'Cancun' }),
    mutate({ postcode: '77720' }),
    mutate({ postcode: null }),
    mutate({ name: 'Other hotel' }),
    mutate({ osm_id: null }),
    mutate({}, [0, 0]),
    mutate({}, [-87.073, 20.629]),
  ])
    assert.equal(exactPremiseCandidate(venue, result(bad)), null);
  assert.equal(
    exactPremiseCandidate(venue, result(feature, mutate({ osm_id: 124 }, [-87.071, 20.631]))),
    null,
  );
  assert.equal(exactPremiseCandidate(venue, { ok: false }), null);
  assert.equal(
    exactPremiseCandidate(
      venue,
      result(mutate({ name: null, osm_key: 'building', osm_value: 'yes' })),
    )?.lat,
    20.63,
  );
});
test('no external query on protected, incomplete, stale or ambiguous records; no locality fallback', async () => {
  let reads = 0,
    searches = 0;
  const deps = {
    readCurrent: async () => {
      reads++;
      return [venue];
    },
    search: async (q, options) => {
      searches++;
      assert.match(q, /Example hotel, Avenida Example, 18, 77710, Playa del Carmen/);
      assert.equal(options.countryCode, 'MX');
      return result(mutate({ type: 'city' }));
    },
  };
  for (const bad of [
    { ...venue, safety_gated: true },
    { ...venue, gated_location_private: true },
    { ...venue, seo_indexable: false },
    { ...venue, category: 'cruising' },
    { ...venue, organization_id: id(401) },
    { ...venue, duplicate_of_id: id(3) },
    { ...venue, closed_at: '2026-01-01' },
    { ...venue, address: 'Avenida Example 180, Playa del Carmen' },
    { ...venue, review_status: 'draft' },
    { ...venue, street: null },
    { ...venue, latitude: 1 },
  ])
    assert.equal(await requestExactPremise(bad, deps), null);
  assert.equal(reads, 0);
  assert.equal(searches, 0);
  for (const rows of [
    [],
    [venue, venue],
    [{ ...venue, snapshot: 'c'.repeat(32) }],
    [{ ...venue, safety_gated: true }],
  ])
    assert.equal(
      await requestExactPremise(venue, { ...deps, readCurrent: async () => rows }),
      null,
    );
  assert.equal(searches, 0);
  assert.equal(await requestExactPremise(venue, deps), null);
  assert.equal(searches, 1);
});

test('actual atomic update/audit skips changed or protected rows and rolls back unexpected trigger writes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table countries(id uuid primary key,code text);create table cities(id uuid primary key,name text,country_id uuid,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
 create table venues(id uuid primary key,city_id uuid,country_id uuid,name text,address text,city text,street text,house_number text,postal_code text,category text default 'hotel',review_status text default 'approved',seo_indexable boolean default true,safety_gated boolean default false,gated_location_private boolean default false,latitude numeric,longitude numeric,lat_f float8 generated always as (latitude::float8) stored,lng_f float8 generated always as (longitude::float8) stored,duplicate_of_id uuid,organization_id uuid,closed_at timestamptz,data_source text,updated_at timestamptz default now(),description text default 'unchanged');
 create table organizations(id uuid,primary_venue_id uuid references venues(id));create table events(id uuid,venue_id uuid references venues(id),organizer_id uuid references venues(id));
 create table venue_coord_fixes(venue_id uuid,mode text,old_lat numeric,old_lng numeric,new_lat numeric,new_lng numeric,city_id uuid,source text);
 create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*100000$$;
 create function public.bad_trigger() returns trigger language plpgsql as $$begin if new.id='${id(4)}' then new.description='unexpected';end if;return new;end$$;create trigger bad_trigger before update on venues for each row execute function bad_trigger();
 insert into countries values('${id(101)}','MX');insert into cities(id,name,country_id,latitude,longitude) values('${id(100)}','Playa del Carmen','${id(101)}',20.629,-87.073);`);
    for (let n = 1; n <= 9; n++)
      await db.exec(
        `insert into venues(id,city_id,country_id,name,address,city,street,house_number,postal_code) values('${id(n)}','${id(100)}','${id(101)}','Example hotel','Avenida Example 18, Playa del Carmen','Playa del Carmen','Avenida Example','18','77710')`,
      );
    await db.exec(
      `insert into organizations values('${id(201)}','${id(6)}');insert into events values('${id(202)}','${id(7)}',null);`,
    );
    const rows = (await db.query(scanSql(id(0), 200))).rows;
    assert.deepEqual(
      rows.map((v) => v.id),
      [1, 2, 3, 4, 5, 8, 9].map(id),
    );
    const entries = rows.map((v) => ({ ...v, ...exactPremiseCandidate(v, result(feature)) }));
    await db.exec(
      `update venues set safety_gated=true where id='${id(2)}';update venues set address='changed publicly' where id='${id(3)}';insert into events values('${id(203)}','${id(8)}',null);`,
    );
    assert.equal((await db.query(currentSql(rows[1]))).rows.length, 0);
    assert.equal((await db.query(currentSql(rows[2]))).rows.length, 0);
    const done = (await db.query(writeSql([...entries.slice(0, 3), entries[5]]))).rows[0];
    assert.deepEqual(done, { written: 1, audited: 1, atomic_guard: 1 });
    assert.deepEqual(
      (await db.query('select venue_id,old_lat,new_lat,source from venue_coord_fixes')).rows,
      [
        {
          venue_id: id(1),
          old_lat: null,
          new_lat: '20.63',
          source: 'script:photon-premise-v2:komoot:W:123',
        },
      ],
    );
    await assert.rejects(db.query(writeSql(entries.slice(3, 5))), /division by zero/);
    // Query ordering: the connection awaits rollback before this query.
    assert.deepEqual(
      (
        await db.query(
          `select id,latitude,description from venues where id in ('${id(4)}','${id(5)}') order by id`,
        )
      ).rows,
      [
        { id: id(4), latitude: null, description: 'unchanged' },
        { id: id(5), latitude: null, description: 'unchanged' },
      ],
    );
    await db.exec(`update cities set latitude=20.630 where id='${id(100)}'`);
    assert.equal((await db.query(currentSql(rows[6]))).rows.length, 0);
    assert.deepEqual((await db.query(writeSql([entries[6]]))).rows[0], {
      written: 0,
      audited: 0,
      atomic_guard: 1,
    });
    assert.equal((await db.query('select count(*)::int n from venue_coord_fixes')).rows[0].n, 1);
  } finally {
    await db.close();
  }
});
