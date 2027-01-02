// Runs *_location_stamps_observe end to end in PGlite. Tables and the role check are
// minimal stand-ins; everything about stamps is the real migration.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const migration = readFileSync(
  resolve(
    dir,
    readdirSync(dir).find((f) => f.endsWith('_location_stamps_observe.sql'))!,
  ),
  'utf8',
);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [EDITOR, VENUE, OTHER, CITY, CITY_OLD, CITY_X, COUNTRY] = [1, 10, 11, 20, 21, 22, 30].map(
  uid,
);
const ALL = ['identity', 'place', 'contact', 'status'];

interface Stamp {
  fingerprint: string;
  groups: Record<
    string,
    { current: Record<string, unknown>; stamp: Record<string, unknown> | null; changed: string[] }
  >;
}
interface Attempt {
  field: string;
  attempted_value: unknown;
  by_person: boolean;
  writer: string;
  hits: number;
  accepted_at: string | null;
}
const db = new PGlite();

async function staff<T>(
  sql: string,
  params: unknown[] = [],
  role = 'editor',
  user = EDITOR,
): Promise<T> {
  await db.query("select set_config('test.uid', $1, false), set_config('test.role', $2, false)", [
    user,
    role,
  ]);
  await db.exec('set role authenticated');
  try {
    return (await db.query<{ r: T }>(sql, params)).rows[0].r;
  } finally {
    await db.exec(
      "reset role; select set_config('test.uid', '', false), set_config('test.role', '', false)",
    );
  }
}
const get = (id = VENUE) => staff<Stamp>('select public.get_location_stamp($1) r', [id]);
const save = async (groups = ALL, opts: { fp?: string; note?: string; id?: string } = {}) =>
  staff<Stamp>('select public.save_location_stamp($1,$2,$3,$4,$5,$6) r', [
    opts.id ?? VENUE,
    groups,
    opts.fp ?? (await get(opts.id)).fingerprint,
    'phone',
    opts.note ?? null,
    null,
  ]);
const attempts = async () =>
  (await db.query<Attempt>('select * from api_private.location_stamp_attempts order by id')).rows;
const venue = async () =>
  (await db.query<Record<string, unknown>>('select * from public.venues where id = $1', [VENUE]))
    .rows[0];

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema api_private;
    grant usage on schema public, auth, api_private to anon, authenticated, service_role;
    create type public.app_role as enum ('admin','moderator','editor','user');
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function api_private.has_any_role_jwt(r public.app_role[]) returns boolean language sql stable as
      $$ select current_setting('test.role', true) = any(r::text[]) $$;
    create table public.profiles (user_id uuid, display_name text);
    create table public.cities (id uuid primary key, duplicate_of_id uuid);
    create table public.venues (
      id uuid primary key, name text, category text, address text, postal_code text, city text, country text,
      city_id uuid, country_id uuid, latitude numeric, longitude numeric, phone text, email text, website text,
      instagram text, closure_status text default 'open', duplicate_of_id uuid, safety_gated boolean default false,
      quality_score int);
    create function public.nightly_fill(v uuid, p text) returns void language plpgsql as
      $$ begin update public.venues set phone = p where id = v; end $$;
    insert into auth.users values ('${EDITOR}');
    insert into public.profiles values ('${EDITOR}', 'Kim');
    insert into public.cities values ('${CITY}', null), ('${CITY_OLD}', '${CITY}'), ('${CITY_X}', null);
  `);
  await db.exec(`begin; ${migration} commit;`);
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(`truncate public.venues cascade;
    insert into public.venues (id, name, category, address, postal_code, city, country, city_id, country_id, latitude, longitude, phone, website)
    values ('${VENUE}', 'Bar', 'bar', 'Main St 1', '10115', 'Berlin', 'DE', '${CITY}', '${COUNTRY}', 52.5, 13.4, '+49301234', 'https://bar.example/'),
           ('${OTHER}', 'Cafe', 'cafe', 'Side St 2', '10115', 'Berlin', 'DE', '${CITY}', '${COUNTRY}', 52.6, 13.4, null, null);`);
});

describe('stamping', () => {
  it('stores the checked values, who and how, including an empty field', async () => {
    const res = await save(ALL, { note: 'Called the owner' });
    expect(res.groups.contact.stamp).toMatchObject({
      method: 'phone',
      note: 'Called the owner',
      verified_by: 'Kim',
    });
    const { rows } = await db.query<{ values: unknown }>(
      "select values from api_private.location_stamps where stamp_group = 'contact'",
    );
    expect(rows[0].values).toEqual({
      phone: '+49301234',
      email: null,
      website: 'https://bar.example/',
      instagram: null,
    });
  });

  it('stamps only the chosen groups and can remove one', async () => {
    expect((await save(['identity', 'contact'])).groups.place.stamp).toBeNull();
    const after = await staff<Stamp>("select public.remove_location_stamp($1, 'contact') r", [
      VENUE,
    ]);
    expect(after.groups.contact.stamp).toBeNull();
    expect(after.groups.identity.stamp).not.toBeNull();
  });

  it('refuses values that changed since the person looked', async () => {
    const { fingerprint } = await get();
    await db.query("update public.venues set phone = '+49309999' where id = $1", [VENUE]);
    await expect(save(ALL, { fp: fingerprint })).rejects.toThrow(/changed in the meantime/);
  });

  it('is for signed-in staff only', async () => {
    await expect(staff('select public.get_location_stamp($1) r', [VENUE], 'user')).rejects.toThrow(
      /Editor access/,
    );
    await expect(
      staff('select public.get_location_stamp($1) r', [VENUE], 'editor', ''),
    ).rejects.toThrow(/Editor access/);
    await db.exec('set role service_role');
    await expect(db.query('select public.get_location_stamp($1)', [VENUE])).rejects.toThrow(
      /permission denied/,
    );
    await db.exec('reset role');
  });
});

describe('recording', () => {
  it('records a job that changes a stamped value and still lets it through', async () => {
    await save();
    await db.query("select public.nightly_fill($1, '+49 30 777')", [VENUE]);
    await db.query("update public.venues set phone = '+49301234' where id = $1", [VENUE]);
    await db.query("select public.nightly_fill($1, '+4930777')", [VENUE]);
    expect((await venue()).phone).toBe('+4930777');
    const rows = await attempts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ field: 'phone', by_person: false, hits: 2 });
    expect(rows[0].writer).toMatch(/nightly_fill$/);
    expect((await get()).groups.contact.changed).toEqual(['phone']);
  });

  it('records filling a field that was checked as empty', async () => {
    await save();
    await db.query("update public.venues set instagram = 'wrongbar' where id = $1", [VENUE]);
    expect((await attempts()).map((a) => a.field)).toEqual(['instagram']);
  });

  it.each([
    ['phone', '+49 (30) 1234'],
    ['website', 'http://www.bar.example'],
    ['name', ' BAR '],
    ['latitude', 52.5002],
    ['city_id', CITY_OLD],
  ])('ignores %s written differently', async (field, value) => {
    await save();
    await db.query(`update public.venues set ${field} = $2 where id = $1`, [VENUE, value]);
    expect(await attempts()).toEqual([]);
  });

  it.each([
    ['latitude', 52.51],
    ['city_id', CITY_X],
    ['closure_status', 'presumed_closed'],
    ['duplicate_of_id', OTHER],
  ])('records a real change of %s', async (field, value) => {
    await save();
    await db.query(`update public.venues set ${field} = $2 where id = $1`, [VENUE, value]);
    expect((await attempts()).map((a) => a.field)).toEqual([field]);
  });

  it('ignores unstamped locations, unstamped groups and other columns', async () => {
    await save(['identity']);
    await db.query("update public.venues set phone = '+491', quality_score = 5");
    expect(await attempts()).toEqual([]);
  });

  it('marks an attempt as accepted when a person stamps that value', async () => {
    await save();
    await db.query("update public.venues set phone = '+49309999' where id = $1", [VENUE]);
    await save();
    expect((await attempts())[0].accepted_at).not.toBeNull();
    const report = await staff<{
      recording: boolean;
      locations: number;
      fields: unknown[];
      recent: unknown[];
    }>('select public.location_stamp_report(10) r');
    expect(report).toMatchObject({
      recording: true,
      locations: 1,
      fields: [{ field: 'phone', automatic: 1, by_people: 0, accepted: 1 }],
    });
    expect(report.recent).toHaveLength(1);
  });

  it('tells people and jobs apart', async () => {
    await save();
    await db.query("select set_config('test.uid', $1, false)", [EDITOR]);
    await db.query("update public.venues set name = 'New Bar' where id = $1", [VENUE]);
    await db.query("select set_config('test.uid', '', false)");
    expect((await attempts())[0]).toMatchObject({ field: 'name', by_person: true });
  });

  it('never stops a write when recording fails', async () => {
    await save();
    await db.exec('alter table api_private.location_stamp_attempts rename to gone');
    try {
      await db.query("update public.venues set phone = '+491' where id = $1", [VENUE]);
      expect((await venue()).phone).toBe('+491');
    } finally {
      await db.exec('alter table api_private.gone rename to location_stamp_attempts');
    }
  });
});

describe('high-risk locations', () => {
  // Timestamp seconds such as 52.593 can match the latitude fixture.
  const stored = async () => {
    const stamps = (await db.query('select * from api_private.location_stamps')).rows;
    return JSON.stringify([...stamps, ...(await attempts())], (key, value) =>
      ['verified_at', 'first_seen_at', 'last_seen_at', 'accepted_at'].includes(key) &&
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
        ? undefined
        : value,
    );
  };

  it('keeps city and country only, and no note', async () => {
    await db.query('update public.venues set safety_gated = true where id = $1', [VENUE]);
    const res = await save(ALL, { note: 'Main St 1, second door' });
    expect(Object.keys(res.groups.place.current).sort()).toEqual(['city_id', 'country_id']);
    expect(await stored()).not.toMatch(/Main St|10115|52\.5/);
  });

  it('drops precise values when a location becomes high-risk', async () => {
    await save(ALL, { note: 'Main St 1' });
    await db.query("update public.venues set address = 'Main St 99' where id = $1", [VENUE]);
    expect(await stored()).toMatch(/Main St/);
    await db.query('update public.venues set safety_gated = true, address = null where id = $1', [
      VENUE,
    ]);
    expect(await stored()).not.toMatch(/Main St|10115|52\.5/);
  });
});
