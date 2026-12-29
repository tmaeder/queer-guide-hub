/**
 * Runs the real migration in PGlite with the real get_public_profile_safe body:
 * lists and search only show a location the member shares with this viewer.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../../../supabase/migrations');
const FILE = readdirSync(DIR).find((f) => f.endsWith('_member_location_visibility.sql'))!;
const SAFE = readFileSync(
  resolve(DIR, '20260618100000_profile_field_visibility_reconcile.sql'),
  'utf8',
).replace(
  'CREATE OR REPLACE FUNCTION public.get_public_profile_safe',
  'CREATE OR REPLACE FUNCTION api_private.get_public_profile_safe',
);

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const VIEWER = id(1);
/** name → [user id, privacy_settings, location] */
const MEMBERS = {
  byDefault: [id(10), {}, 'Zurich, Switzerland'],
  everyone: [id(11), { location_visibility: 'public' }, 'Zurich, Switzerland'],
  community: [id(12), { location_visibility: 'community' }, 'Zurich, Switzerland'],
  friendsOnlyFriend: [id(13), { location_visibility: 'friends' }, 'Zurich, Switzerland'],
  friendsOnlyStranger: [id(14), { location_visibility: 'friends' }, 'Zurich, Switzerland'],
  hidden: [id(15), { location_visibility: 'private' }, 'Zurich, Switzerland'],
  hiddenFriend: [id(16), { location_visibility: 'private' }, 'Zurich, Switzerland'],
  legacyOptOut: [id(17), { location_public: false }, 'Zurich, Switzerland'],
  privateProfile: [id(18), { profile_visibility: 'private' }, 'Zurich, Switzerland'],
  blocked: [id(19), {}, 'Zurich, Switzerland'],
  noLocation: [id(20), {}, null],
  elsewhere: [id(21), {}, '100% Berlin, Germany'],
} as const;
const VISIBLE = ['byDefault', 'community', 'everyone', 'friendsOnlyFriend'];
const nameOf = (uid: string) => Object.entries(MEMBERS).find(([, m]) => m[0] === uid)?.[0] ?? uid;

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
  for (const [uid, ps, location] of Object.values(MEMBERS)) {
    await db.query(
      'insert into public.profiles (user_id, privacy_settings, location) values ($1, $2, $3)',
      [uid, JSON.stringify(ps), location],
    );
  }
  await db.query(
    `insert into public.user_relationships values
       ($1, $2, 'friend', 'accepted'), ($3, $1, 'friend', 'accepted'), ($4, $1, 'block', 'accepted')`,
    [VIEWER, MEMBERS.friendsOnlyFriend[0], MEMBERS.hiddenFriend[0], MEMBERS.blocked[0]],
  );
  await db.exec(readFileSync(resolve(DIR, FILE), 'utf8'));
});
afterAll(() => db?.close());

const as = (uid: string) => db.query(`select set_config('test.uid', $1, false)`, [uid]);
const ALL = Object.values(MEMBERS).map((m) => m[0]);

const listed = async () =>
  (
    await db.query<{ user_id: string; location: string }>(
      'select * from public.member_locations($1::uuid[])',
      [ALL],
    )
  ).rows;
const found = async (q: string) =>
  (
    await db.query<{ id: string }>(
      'select member_ids_by_location as id from public.member_ids_by_location($1)',
      [q],
    )
  ).rows
    .map((r) => nameOf(r.id))
    .sort();

describe('member locations in lists', () => {
  it('returns only locations shared with this viewer', async () => {
    await as(VIEWER);
    const rows = await listed();
    expect(rows.map((r) => nameOf(r.user_id)).sort()).toEqual([...VISIBLE, 'elsewhere'].sort());
    expect(rows.find((r) => nameOf(r.user_id) === 'everyone')?.location).toBe(
      'Zurich, Switzerland',
    );
  });

  it('returns nothing to a signed-out visitor', async () => {
    await as('');
    expect(await listed()).toEqual([]);
    expect(await found('zurich')).toEqual([]);
  });
});

describe('finding members by location', () => {
  it('does not find members who hide their location from this viewer', async () => {
    await as(VIEWER);
    expect(await found(' ZURICH ')).toEqual([...VISIBLE].sort());
  });

  it('reads % and _ as text, and an empty search finds nobody', async () => {
    await as(VIEWER);
    expect(await found('%')).toEqual(['elsewhere']);
    expect(await found('_')).toEqual([]);
    expect(await found('  ')).toEqual([]);
  });
});

it('only signed-in members may call either function', async () => {
  const { rows } = await db.query<{ r: string; ok: boolean }>(`
    select r || ':' || f as r, has_function_privilege(r, f, 'EXECUTE') as ok
      from unnest(array['anon','authenticated']) r,
           unnest(array['public.member_locations(uuid[])','public.member_ids_by_location(text)']) f`);
  for (const { r, ok } of rows) expect(ok, r).toBe(r.startsWith('authenticated'));
});
