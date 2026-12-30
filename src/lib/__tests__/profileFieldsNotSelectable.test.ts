/** Runs the real migration in PGlite: fields with a visibility setting are not directly readable. */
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

const HIDDEN = [
  'gender_identity',
  'sexual_orientation',
  'pronouns',
  'occupation',
  'education',
  'website',
  'social_links',
  'relationship_status',
  'has_children',
  'has_pets',
  'age_range',
  'privacy_settings',
];
const DIRECTORY = [
  'user_id',
  'display_name',
  'avatar_url',
  'bio',
  'user_mode',
  'is_business',
  'verified_identity',
  'created_at',
];

/** The live allowlist text: 99991790020600 as narrowed by 99991796686541 and the location one. */
const base = read('_production_security_gate_reconciliation.sql');
const EXPOSURE = base
  .slice(
    base.indexOf('create or replace function public.profiles_column_exposure()'),
    base.indexOf('revoke all on function public.profiles_column_exposure()'),
  )
  .replace(/'(last_active_at|last_seen_at|location)',\s*/g, '');

let db: PGlite;
const as = async (role: string, sql: string) => {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.exec('reset role');
  }
};
const exposed = async () =>
  (await db.query('select * from public.profiles_column_exposure()')).rows;

beforeAll(async () => {
  db = await PGlite.create();
  const cols = [...DIRECTORY, ...HIDDEN];
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.profiles (${cols.map((c) => `${c} text`).join(', ')});
    insert into public.profiles (user_id, gender_identity) values ('u1', 'Agender');
    grant select (${DIRECTORY.join(', ')}, website) on public.profiles to anon;
    grant select (${cols.join(', ')}) on public.profiles to authenticated;
    grant update (gender_identity, privacy_settings) on public.profiles to authenticated;
    create function public.member_card_details(uuid[]) returns int language sql as 'select 1';
  `);
  await db.exec(EXPOSURE);
  expect(await exposed()).toEqual([]);
  const sql = read('_profile_fields_not_selectable.sql');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});
afterAll(() => db?.close());

it.each(['anon', 'authenticated'])('%s reads directory columns only', async (role) => {
  expect(await as(role, `select ${DIRECTORY.join(', ')} from public.profiles`)).toHaveLength(1);
  for (const col of HIDDEN) {
    await expect(as(role, `select ${col} from public.profiles`), col).rejects.toThrow(
      /permission denied/,
    );
  }
});

it('a member can still save these fields', async () => {
  await as(
    'authenticated',
    `update public.profiles set gender_identity = 'Man' where user_id = 'u1'`,
  );
});

it('the exposure check reports a later re-grant of any of them', async () => {
  expect(await exposed()).toEqual([]);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`grant select (${HIDDEN.join(', ')}) on public.profiles to ${role}`);
  }
  expect(await exposed()).toHaveLength(HIDDEN.length * 2);
});
