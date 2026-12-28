/**
 * Runs two migrations in PGlite: an event that moves to another city loses the
 * old position and postcode but never correct ones, and events take over the
 * building's accessibility facts in batches.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const read = (suffix: string) =>
  readFileSync(
    join(
      DIR,
      readdirSync(DIR).find((f) => f.endsWith(suffix))!,
    ),
    'utf8',
  );
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [DUBLIN, ENNIS, HOTEL, LOCATED, EVENT] = [1, 2, 3, 4, 5].map(id);

let db: PGlite;
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const event = async (which = EVENT) =>
  (await rows(`select * from public.events where id = '${which}'`))[0];
const stamp = (value: number) => ({ value, source: 'derived:city_centroid' });
const midpoint = JSON.stringify({ latitude: stamp(53.3498), longitude: stamp(-6.2603) });
const byPerson = (sql: string) => db.exec(`set role authenticated; ${sql}; reset role;`);

beforeEach(async () => {
  db = new PGlite();
  const helper = read('_address_point_replaces_city_centroid.sql');
  await db.exec(
    `
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema cron;
    create table cron.job(jobname text);
    create table public.admin_automations(slug text, name text, description text);
    create table public.cities(id uuid primary key, latitude numeric, longitude numeric);
    create table public.venues(id uuid primary key, city_id uuid, latitude numeric, longitude numeric, postal_code text,
      address text, accessibility_attributes text[], duplicate_of_id uuid, review_status text);
    create table public.events(id uuid primary key, city_id uuid, venue_id uuid, latitude numeric, longitude numeric,
      postal_code text, address text, start_date timestamptz default now() + interval '9 days', duplicate_of_id uuid,
      field_provenance jsonb default '{}', enrichment_status jsonb, target_groups text[], accessibility_notes text,
      accessibility_attributes text[] default '{}');
    create function public.haversine_m(a numeric, b numeric, c numeric, d numeric) returns double precision language sql immutable as
      $$ select 2 * 6371000 * asin(sqrt(power(sin(radians((c - a) / 2)), 2)
        + cos(radians(a)) * cos(radians(c)) * power(sin(radians((d - b) / 2)), 2))) $$;
    ${helper.slice(helper.indexOf('create or replace function public.event_has_city_centroid'), helper.indexOf('CREATE OR REPLACE FUNCTION'))}
    create function public.apply_entity_location(text, uuid, text, jsonb, text) returns text language plpgsql as $f$
      declare assignments text; begin assignments:='x=1'||$3'; return assignments; end $f$;
    grant usage on schema public to authenticated; grant all on all tables in schema public to authenticated;
    insert into public.cities values ('${DUBLIN}', 53.3498, -6.2603), ('${ENNIS}', 52.8463, -8.9807);
    insert into public.venues(id, city_id, postal_code, address, latitude, longitude) values
      ('${HOTEL}', '${ENNIS}', 'V95 C9CT', 'Limerick Road, Ennis, V95 C9CT', null, null),
      ('${LOCATED}', '${ENNIS}', null, 'Main Street', 52.84, -8.98);`.replace(
      "'x=1'||$3'",
      "'x=1||$3'",
    ),
  );
});

const migrate = () => db.exec(read('_event_move_drops_old_position.sql'));
const insert = (extra: Record<string, string> = {}) => {
  const row = {
    id: `'${EVENT}'`,
    city_id: `'${DUBLIN}'`,
    latitude: '53.3498',
    longitude: '-6.2603',
    postal_code: `'D01 P5P5'`,
    address: `'Parnell Square, Dublin'`,
    field_provenance: `'${midpoint}'`,
    ...extra,
  };
  return db.exec(
    `insert into public.events(${Object.keys(row).join(',')}) values (${Object.values(row).join(',')})`,
  );
};

describe('an event moves to another city (Dublin to Ennis)', () => {
  it('drops the Dublin midpoint when the city is edited, and takes the postcode with the venue', async () => {
    await migrate();
    await insert();
    await byPerson(
      `update public.events set city_id = '${ENNIS}', address = 'Limerick Road, Ennis'`,
    );
    expect(await event()).toMatchObject({ latitude: null, longitude: null, postal_code: null });
    expect((await event()).enrichment_status).toMatchObject({
      geography: { state: 'review', reason: 'moved_without_position' },
    });
  });

  it('does it in one save when venue and city change together', async () => {
    await migrate();
    await insert();
    await byPerson(`update public.events set city_id = '${ENNIS}', venue_id = '${HOTEL}'`);
    expect(await event()).toMatchObject({ latitude: null, postal_code: 'V95 C9CT' });
    await byPerson(
      `update public.events set city_id = '${DUBLIN}', venue_id = null, latitude = 53.3, longitude = -6.2`,
    );
    await byPerson(`update public.events set city_id = '${ENNIS}', venue_id = '${LOCATED}'`);
    expect(Number((await event()).latitude)).toBe(52.84);
  });

  it('keeps correct data', async () => {
    await migrate();
    // Same city, another venue.
    await insert({
      city_id: `'${ENNIS}'`,
      latitude: '52.85',
      longitude: '-8.99',
      field_provenance: `'{}'`,
    });
    await byPerson(`update public.events set venue_id = '${HOTEL}'`);
    expect(Number((await event()).latitude)).toBe(52.85);
    // The city was wrong, the position right.
    await db.exec(
      `update public.events set venue_id = null, city_id = '${DUBLIN}', latitude = 52.85, longitude = -8.99`,
    );
    await byPerson(`update public.events set city_id = '${ENNIS}'`);
    expect(Number((await event()).latitude)).toBe(52.85);
    // A job relinks the city: an exact position is not its business.
    await db.exec(`update public.events set city_id = '${DUBLIN}'`);
    expect(Number((await event()).latitude)).toBe(52.85);
    // A new position in the same save wins.
    await byPerson(
      `update public.events set city_id = '${ENNIS}', latitude = 52.9, longitude = -8.9`,
    );
    expect(Number((await event()).latitude)).toBe(52.9);
  });

  it('repairs events that moved before', async () => {
    await insert({
      city_id: `'${ENNIS}'`,
      venue_id: `'${HOTEL}'`,
      address: `'Limerick Road, Ennis, V95 C9CT'`,
    });
    await insert({ id: `'${id(6)}'` });
    await migrate();
    expect(await event()).toMatchObject({ latitude: null, postal_code: 'V95 C9CT' });
    expect(await event(id(6))).toMatchObject({ postal_code: 'D01 P5P5' });
    expect(Number((await event(id(6))).latitude)).toBe(53.3498);
  });
});

describe('accessibility facts of the venue', () => {
  const run = async (batch = 40) =>
    (await rows(`select public.run_event_inherit_moat_from_venue(${batch}) r`))[0].r;

  beforeEach(async () => {
    await db.exec(read('_event_accessibility_from_venue_in_batches.sql'));
    await db.exec(`alter table public.venues add target_groups text[] default '{lesbians}';
      update public.venues set accessibility_attributes = '{wheelchair-accessible,sign-language-interpreted}' where id = '${HOTEL}';
      insert into public.events(id, venue_id, start_date) values
        ('${id(10)}', '${HOTEL}', now() - interval '9 days'), ('${id(11)}', '${HOTEL}', now() + interval '9 days'),
        ('${id(12)}', '${HOTEL}', now() + interval '1 day');
      insert into public.events(id, venue_id, accessibility_attributes) values ('${id(13)}', '${HOTEL}', '{captioning}');
      insert into public.events(id, venue_id, field_provenance) values
        ('${id(14)}', '${HOTEL}', '{"accessibility_attributes":{"source":"manual"}}');`);
  });

  it('works in resumable batches, upcoming first, and stops when done', async () => {
    expect(await run(2)).toMatchObject({ accessibility_inherited: 2 });
    expect((await event(id(10))).accessibility_attributes).toEqual([]);
    expect(await run(2)).toMatchObject({ accessibility_inherited: 1 });
    expect(await run(2)).toEqual({ accessibility_inherited: 0, followed_venue: 0, cleared: 0 });
  });

  it('hands over building facts only, with their origin', async () => {
    await run();
    expect(await event(id(12))).toMatchObject({
      accessibility_attributes: ['wheelchair-accessible'],
      target_groups: null,
      accessibility_notes: null,
      field_provenance: { accessibility_attributes: { source: 'venue', source_ref: HOTEL } },
    });
    expect((await event(id(13))).accessibility_attributes).toEqual(['captioning']);
    expect((await event(id(14))).accessibility_attributes).toEqual([]);
  });

  it('follows the venue and lets go when the link ends', async () => {
    await run();
    await db.exec(`update public.venues set accessibility_attributes = '{not-wheelchair-accessible}' where id = '${HOTEL}';
      update public.events set venue_id = null where id = '${id(11)}'`);
    expect(await run()).toEqual({ accessibility_inherited: 0, followed_venue: 2, cleared: 1 });
    expect(await event(id(11))).toMatchObject({
      accessibility_attributes: [],
      field_provenance: {},
    });
    expect((await event(id(12))).accessibility_attributes).toEqual(['not-wheelchair-accessible']);
  });
});
