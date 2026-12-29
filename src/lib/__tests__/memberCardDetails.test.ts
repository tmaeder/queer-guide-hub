/**
 * Runs the real migration in PGlite with the real get_public_profile_safe body: the
 * directory shows and finds gender, pronouns and occupation only where they are shared.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../../../supabase/migrations');
const FILE = readdirSync(DIR).find((f) => f.endsWith('_member_card_details.sql'))!;
const SAFE = readFileSync(
  resolve(DIR, '20260618100000_profile_field_visibility_reconcile.sql'),
  'utf8',
).replace(
  'CREATE OR REPLACE FUNCTION public.get_public_profile_safe',
  'CREATE OR REPLACE FUNCTION api_private.get_public_profile_safe',
);

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const VIEWER = id(1);
/** Everyone is a non-binary nurse with they/them; only the settings differ. */
const MEMBERS: Record<string, [string, Record<string, unknown>]> = {
  stranger: [id(10), {}],
  friend: [id(11), {}],
  sharesGender: [id(12), { identity_visibility: 'community' }],
  hidesPronouns: [id(13), { pronouns_visibility: 'private' }],
  hidesJob: [id(14), { interests_visibility: 'private' }],
  jobForFriends: [id(15), { interests_visibility: 'friends' }],
  privateProfile: [id(16), { profile_visibility: 'private', identity_visibility: 'public' }],
  blocked: [id(17), { identity_visibility: 'public' }],
};

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema api_private;
    create type public.app_role as enum ('admin');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.has_role_jwt(public.app_role) returns boolean language sql as
      $$ select false $$;
    create table public.user_relationships (user_id uuid, target_user_id uuid,
      relationship_type text, status text);
    create function public.are_friends(a uuid, b uuid) returns boolean language sql stable as
      $$ select exists (select 1 from public.user_relationships r
          where r.relationship_type = 'friend' and r.status = 'accepted'
            and ((r.user_id = a and r.target_user_id = b) or (r.user_id = b and r.target_user_id = a))) $$;
    create table public.profiles (id uuid default gen_random_uuid(), user_id uuid primary key,
      display_name text, username text, bio text, avatar_url text, created_at timestamptz default now(),
      is_business boolean, user_mode text, privacy_settings jsonb, location text, pronouns text,
      website text, social_links jsonb, interests jsonb, occupation text, education text,
      gender_identity text, sexual_orientation text, current_relationship_status text);
  `);
  await db.exec(SAFE);
  for (const [uid, ps] of Object.values(MEMBERS)) {
    await db.query(
      `insert into public.profiles (user_id, privacy_settings, gender_identity, sexual_orientation,
         pronouns, occupation, education)
       values ($1, $2, 'Non-binary', 'Queer', 'they/them', 'Nurse', 'PhD')`,
      [uid, JSON.stringify(ps)],
    );
  }
  await db.query(
    `insert into public.user_relationships values
       ($1, $2, 'friend', 'accepted'), ($3, $1, 'block', 'accepted')`,
    [VIEWER, MEMBERS.friend[0], MEMBERS.blocked[0]],
  );
  await db.exec(readFileSync(resolve(DIR, FILE), 'utf8'));
});
afterAll(() => db?.close());

const as = (uid: string) => db.query(`select set_config('test.uid', $1, false)`, [uid]);
const nameOf = (uid: string) => Object.entries(MEMBERS).find(([, m]) => m[0] === uid)![0];

type Row = Record<'user_id' | 'pronouns' | 'gender_identity' | 'occupation', string | null>;
/** Names of the members whose given field the viewer receives. */
const shown = async (field: keyof Row) =>
  (
    await db.query<Row>('select * from public.member_card_details($1::uuid[])', [
      Object.values(MEMBERS).map((m) => m[0]),
    ])
  ).rows
    .filter((r) => r[field])
    .map((r) => nameOf(r.user_id!))
    .sort();
const found = async (
  gender: string | null,
  job: string | null = null,
  school: string | null = null,
) =>
  (
    await db.query<{ id: string }>('select public.member_ids_by_details($1, $2, $3) as id', [
      gender,
      job,
      school,
    ])
  ).rows
    .map((r) => nameOf(r.id))
    .sort();

const JOB_VISIBLE = ['friend', 'hidesPronouns', 'sharesGender', 'stranger'];

describe('member directory details', () => {
  it('shows each field only where the member shares it with this viewer', async () => {
    await as(VIEWER);
    expect(await shown('gender_identity')).toEqual(['friend', 'sharesGender']);
    expect(await shown('pronouns')).toEqual([
      'friend',
      'hidesJob',
      'jobForFriends',
      'sharesGender',
      'stranger',
    ]);
    expect(await shown('occupation')).toEqual(JOB_VISIBLE);
  });

  it('never returns sexual orientation', async () => {
    await as(VIEWER);
    const { fields } = await db.query('select * from public.member_card_details(array[]::uuid[])');
    expect(fields.map((f) => f.name)).toEqual([
      'user_id',
      'location',
      'pronouns',
      'gender_identity',
      'occupation',
    ]);
  });

  it('finds members only by what they share with this viewer', async () => {
    await as(VIEWER);
    expect(await found('Non-binary')).toEqual(['friend', 'sharesGender']);
    expect(await found(null, ' nur')).toEqual(JOB_VISIBLE);
    expect(await found(null, null, 'PhD')).toEqual(JOB_VISIBLE);
    expect(await found('Non-binary', 'nurse', 'PhD')).toEqual(['friend', 'sharesGender']);
    expect(await found('Man')).toEqual([]);
  });

  it('matches nobody without a filter, and reads % as text', async () => {
    await as(VIEWER);
    expect(await found(null)).toEqual([]);
    expect(await found('', ' ', '')).toEqual([]);
    expect(await found(null, '%')).toEqual([]);
  });

  it('returns nothing to a signed-out visitor', async () => {
    await as('');
    expect(await shown('pronouns')).toEqual([]);
    expect(await found(null, 'nurse')).toEqual([]);
  });
});

it('only signed-in members may call either function', async () => {
  const { rows } = await db.query<{ r: string; ok: boolean }>(`
    select r, has_function_privilege(r, f, 'EXECUTE') as ok
      from unnest(array['anon','authenticated']) r,
           unnest(array['public.member_card_details(uuid[])',
                        'public.member_ids_by_details(text,text,text)']) f`);
  for (const { r, ok } of rows) expect(ok, r).toBe(r === 'authenticated');
});
