/** Runs the real migration in PGlite: nobody reads profiles.location directly, owners still write it. */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../../../supabase/migrations');
const read = (suffix: string) =>
  readFileSync(
    resolve(
      DIR,
      readdirSync(DIR).find((f) => f.endsWith(suffix))!,
    ),
    'utf8',
  );

/** The live allowlist text: 99991790020600 as narrowed by 99991796686541. */
const base = read('_production_security_gate_reconciliation.sql');
const EXPOSURE = base
  .slice(
    base.indexOf('create or replace function public.profiles_column_exposure()'),
    base.indexOf('revoke all on function public.profiles_column_exposure()'),
  )
  .replace(/'last_active_at',\s*'last_seen_at',\s*/g, '');

let db: PGlite;
const as = async (role: string, sql: string) => {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec('reset role');
  }
};

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.profiles (user_id int, bio text, location text);
    insert into public.profiles values (1, 'hi', 'Berlin, Germany');
    grant select (user_id, bio, location) on public.profiles to anon, authenticated;
    grant update (bio, location) on public.profiles to authenticated;
    create function public.member_locations(uuid[]) returns int language sql as 'select 1';
  `);
  await db.exec(EXPOSURE);
  const sql = read('_profiles_location_not_selectable.sql');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});
afterAll(() => db?.close());

it.each(['anon', 'authenticated'])('%s reads the row but not its location', async (role) => {
  expect(await as(role, 'select user_id, bio from public.profiles')).toHaveLength(1);
  await expect(as(role, 'select location from public.profiles')).rejects.toThrow(
    /permission denied/,
  );
  await expect(
    as(role, `select user_id from public.profiles where location ilike '%berlin%'`),
  ).rejects.toThrow(/permission denied/);
});

it('a member can still save a location', async () => {
  await as('authenticated', `update public.profiles set location = 'Zurich' where user_id = 1`);
});

it('the exposure check reports a later re-grant', async () => {
  expect((await db.query('select * from public.profiles_column_exposure()')).rows).toEqual([]);
  await db.exec('grant select (location) on public.profiles to anon');
  expect((await db.query('select * from public.profiles_column_exposure()')).rows).toHaveLength(1);
});
