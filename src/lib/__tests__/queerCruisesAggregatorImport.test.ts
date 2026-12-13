// Runs the port-city files (99991797180023..32) and 99991797180038_queer_cruises_2027_2028_aggregators end to end in PGlite
// against the real cruise_sailings / cruise_ports DDL and minimal stand-ins
// for events, cities, organizations, city_resolve_or_create and org_mint.
// The migration's own postconditions (P1-P4) run inside it; these tests
// check what it wrote and that it skips cleanly on a database without the
// production cities.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(resolve(process.cwd(), 'supabase/migrations', f), 'utf8');
const migration = read('99991797180038_queer_cruises_2027_2028_aggregators.sql');
// The port cities are created by their own files first (one long statement
// timed out on db push); the load only looks them up.
const cityParts = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
  .filter((f) => /_queer_cruises_aggregator_cities_\d+\.sql$/.test(f))
  .sort()
  .map(read);
const cruiseDdl = read('99991796890223_cruise_sailings.sql');

const block = (start: string) => {
  const i = cruiseDdl.indexOf(start);
  const j = cruiseDdl.indexOf('\n);', i);
  if (i < 0 || j < 0) throw new Error(`DDL block not found: ${start}`);
  return cruiseDdl.slice(i, j + 3);
};

// Rows of a VALUES list, by the temp table they are inserted into.
const valuesOf = (table: string) => {
  const i = migration.indexOf(`insert into ${table} values\n`);
  const j = migration.indexOf(';\n', i);
  return migration.slice(i, j);
};
const placeRows = [
  ...valuesOf('_qc_place').matchAll(
    /^\('((?:[^']|'')*)','((?:[^']|'')*)','([A-Z]{2})',(\S+?)::numeric,(\S+?)::numeric,'(\w+)',(?:'([0-9a-f-]{36})'|null)::uuid\)/gm,
  ),
].map((m) => ({ key: m[1], town: m[2], cc: m[3], mode: m[6], pin: m[7] ?? null }));
const sailingRows = [
  ...valuesOf('_qc_sailing').matchAll(/^\('([0-9a-f]{8})',(?:'([0-9a-f-]{36})'|null)::uuid,/gm),
].map((m) => ({ key: m[1], existing: m[2] ?? null }));
const SAILINGS = 204;
const portRows = [...valuesOf('_qc_port').matchAll(/^\('([0-9a-f]{8})',(\d+),/gm)];

const schema = `
create table public.countries (id uuid primary key default gen_random_uuid(), code text unique, name text);
create table public.cities (
  id uuid primary key default gen_random_uuid(), name text, country_id uuid,
  latitude numeric, longitude numeric, duplicate_of_id uuid, timezone text);
create table public.organizations (
  id uuid primary key default gen_random_uuid(), name text, website_domain text,
  duplicate_of_id uuid, created_at timestamptz default now());
create table public.events (
  id uuid primary key default gen_random_uuid(), slug text unique, title text, description text,
  event_type text, start_date timestamptz, end_date timestamptz, city_id uuid, city text,
  timezone text, country text, website text, is_free boolean, organizer_name text,
  target_groups text[], status text, liveness_status text, data_source text, is_public boolean,
  duplicate_of_id uuid);
create function public.haversine_m(a numeric, b numeric, c numeric, d numeric) returns double precision
language sql immutable as $f$
  select 2 * 6371000 * asin(sqrt(power(sin(radians((c - a) / 2)), 2)
    + cos(radians(a)) * cos(radians(c)) * power(sin(radians((d - b) / 2)), 2)))
$f$;
create function public.city_resolve_or_create(
  p_name text, p_country_code text, p_lat numeric, p_lng numeric, p_source_slug text, p_actor text)
returns table(city_id uuid, action text, match_type text, confidence numeric, reason text, candidates jsonb)
language plpgsql as $f$
declare v uuid;
begin
  -- stand-in refusal, so the fallback path is exercised
  if p_name = 'Braubach' then
    return query select null::uuid, 'refused'::text, null::text, null::numeric, 'too close'::text, null::jsonb;
    return;
  end if;
  -- like the real resolver, a second call finds the row the first one made
  select c.id into v from public.cities c
   where c.name = p_name and c.country_id = (select id from public.countries where code = p_country_code);
  if v is not null then
    return query select v, 'matched'::text, null::text, 1::numeric, null::text, null::jsonb;
    return;
  end if;
  insert into public.cities(name, country_id, latitude, longitude)
  values (p_name, (select id from public.countries where code = p_country_code), p_lat, p_lng)
  returning id into v;
  return query select v, 'created'::text, null::text, 1::numeric, null::text, null::jsonb;
end $f$;
create function public.org_mint(p_name text, p_website text, p_city_id uuid, p_country_id uuid,
  p_logo text, p_role text, p_provenance jsonb, p_status text)
returns uuid language sql as $f$
  insert into public.organizations(name, website_domain)
  values (p_name, regexp_replace(regexp_replace(p_website, '^https?://(www\\.)?', ''), '/.*$', ''))
  returning id $f$;
${block('create table if not exists public.cruise_sailings')}
${block('create table if not exists public.cruise_ports')}
`;

let db: PGlite;
afterEach(async () => {
  await db?.close();
});

async function seed({ withPins }: { withPins: boolean }) {
  db = new PGlite();
  await db.exec(schema);
  const ccs = [...new Set(placeRows.map((p) => p.cc).concat(['US', 'CA', 'BE', 'DE']))];
  for (const cc of ccs) await db.query('insert into countries(code, name) values ($1, $1)', [cc]);
  if (withPins) {
    for (const p of placeRows.filter((x) => x.mode === 'pin')) {
      await db.query(
        `insert into cities(id, name, country_id, timezone) values ($1, $2, (select id from countries where code = $3), 'UTC')
         on conflict (id) do nothing`,
        [p.pin, p.town, p.cc],
      );
    }
  }
  // the existing cruise events the migration completes
  for (const s of sailingRows.filter((x) => x.existing)) {
    await db.query(
      `insert into events(id, slug, title, event_type) values ($1, $2, 'existing', 'cruise')`,
      [s.existing, `existing-${s.key}`],
    );
  }
}

describe('queer cruises 2027/2028 aggregator import', () => {
  it('parses a plausible load out of the migration', () => {
    expect(cityParts.length).toBe(7);
    expect(sailingRows.length).toBe(SAILINGS);
    expect(sailingRows.filter((s) => s.existing).length).toBe(2);
    expect(placeRows.length).toBeGreaterThan(200);
    expect(portRows.length).toBeGreaterThan(800);
  });

  it('loads every sailing, links organizations and writes complete itineraries', async () => {
    await seed({ withPins: true });
    for (const part of cityParts) await db.exec(part);
    await db.exec(migration);

    const n = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0].n);
    expect(await n('select count(*)::int n from cruise_sailings')).toBe(SAILINGS);
    expect(
      await n(`select count(*)::int n from cruise_sailings cs join events e on e.id = cs.event_id
         where e.organizer_name is not null and cs.organization_id is null`),
    ).toBe(0);
    expect(
      await n(
        "select count(*)::int n from events where event_type = 'cruise' and slug not like 'existing-%'",
      ),
    ).toBe(202);
    expect(await n('select count(*)::int n from cruise_ports')).toBe(portRows.length);
    // one organization per operator, not one per sailing
    expect(await n('select count(*)::int n from organizations')).toBeLessThan(60);
    // the refused town is kept as a note, never attached to a wrong city
    expect(
      await n(
        "select count(*)::int n from cruise_ports where note like 'Call at %' and city_id is null",
      ),
    ).toBeGreaterThan(0);
    // the load finds the cities the earlier files created: only the
    // deliberate notes (no coordinates, namesakes, the refused stand-in)
    // stay without a city
    expect(
      await n("select count(*)::int n from cruise_ports where note like 'Call at %'"),
    ).toBeLessThan(40);
    // sea-day rows never carry a time or an overnight flag
    expect(
      await n(
        'select count(*)::int n from cruise_ports where is_sea_day and (arrive_time is not null or depart_time is not null or is_overnight)',
      ),
    ).toBe(0);
  });

  it('is idempotent', async () => {
    await seed({ withPins: true });
    for (const part of cityParts) await db.exec(part);
    await db.exec(migration);
    for (const part of cityParts) await db.exec(part);
    await db.exec(migration);
    const n = Number(
      (await db.query<{ n: number }>('select count(*)::int n from cruise_sailings')).rows[0].n,
    );
    expect(n).toBe(SAILINGS);
  });

  it('skips the load on a database without the production cities', async () => {
    await seed({ withPins: false });
    for (const part of cityParts) await db.exec(part);
    await db.exec(migration);
    const n = Number(
      (await db.query<{ n: number }>('select count(*)::int n from cruise_sailings')).rows[0].n,
    );
    expect(n).toBe(0);
  });
});
