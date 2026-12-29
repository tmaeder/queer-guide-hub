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
const readMigration = (name: string) => readFileSync(resolve(DIR, name), 'utf8');
const VIS = readMigration('20260618100000_profile_field_visibility_reconcile.sql');
const resolverStart = VIS.indexOf(
  'CREATE OR REPLACE FUNCTION public.resolve_profile_field_visibility',
);
const resolver = VIS.slice(resolverStart, VIS.indexOf('$$;', resolverStart) + 3);

// The 20260618 profile lens used by the original test predates private basic
// cards, test-account gating, age, flags, shared interests and languages.
// Compose the actual current repo definitions through their exact anchors;
// this body also matches the deployed function definition at review time.
const full = readMigration('20260910172218_profile_identity_flags.sql');
const fullStart = full.indexOf('CREATE OR REPLACE FUNCTION public.get_public_profile_safe');
let safe = full
  .slice(fullStart, full.indexOf('$function$;', fullStart) + 11)
  .replace(
    'CREATE OR REPLACE FUNCTION public.get_public_profile_safe',
    'CREATE OR REPLACE FUNCTION api_private.get_public_profile_safe',
  );
function patchExactly(body: string, from: string, to: string): string {
  if (body.split(from).length !== 2) throw new Error('profile lens fixture anchor changed');
  return body.replace(from, () => to);
}
for (const file of [
  '99991795467849_member_basic_cards.sql',
  '99991797025779_profile_age_visibility.sql',
  '99991797028109_profile_public_languages.sql',
]) {
  const sql = readMigration(file);
  const from = /v_from text := \$a\$([\s\S]*?)\$a\$/.exec(sql)![1];
  const to = /v_to\s+text := \$b\$([\s\S]*?)\$b\$/.exec(sql)![1];
  safe = patchExactly(safe, from, to);
}
const hide = readMigration('99991795523574_hide_test_accounts.sql');
const hideAnchor = hide.slice(hide.indexOf("('api_private.get_public_profile_safe(uuid)'"));
const hidePair = /\$a\$([\s\S]*?)\$a\$,\s*\$b\$([\s\S]*?)\$b\$/.exec(hideAnchor)!;
safe = patchExactly(safe, hidePair[1], hidePair[2]);
const interests = readMigration('99991798139914_unified_into_picker.sql');
const interestAnchor = interests.slice(
  interests.indexOf("array['api_private.get_public_profile_safe(uuid)'"),
);
const interestPair = /\$q\$([\s\S]*?)\$q\$,\s*\$q\$([\s\S]*?)\$q\$/.exec(interestAnchor)!;
safe = patchExactly(safe, interestPair[1], interestPair[2]);
const testStart = hide.indexOf('create or replace function api_private.viewer_sees_test_accounts');
const testAccounts = hide.slice(testStart, hide.indexOf('$fn$;', testStart) + 5);
const sharedStart = interests.indexOf(
  'create or replace function api_private.shared_interest_slugs',
);
const shared = interests.slice(sharedStart, interests.indexOf('$function$;', sharedStart) + 11);
const SAFE = [resolver, testAccounts, shared, safe].join('\n');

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
  blockedByViewer: [id(18), { identity_visibility: 'public' }],
  testAccount: [id(19), { identity_visibility: 'public' }],
  malformedPrivacy: [id(20), { contact_public: 'DO_NOT_LEAK_SYNTHETIC_BAD_SETTING' }],
  malformedSocial: [id(21), { contact_visibility: 'public' }],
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
    create function api_private.has_role_jwt(public.app_role) returns boolean language sql as
      $$ select coalesce(current_setting('test.admin', true)='true',false) $$;
    create function public.has_role_jwt(public.app_role) returns boolean language sql as
      $$ select api_private.has_role_jwt($1) $$;
    grant usage on schema auth to authenticated, anon, service_role;
    grant usage on schema api_private to authenticated, anon, service_role;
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
      gender_identity text, sexual_orientation text, current_relationship_status text,
      is_test_account boolean default false, date_of_birth date, identity_flags text[],
      social_accounts jsonb default '[]'::jsonb, languages text[]);
    create table public.user_interests (user_id uuid, tag_id uuid);
    create table public.interest_terms (tag_id uuid, category text, sort_order int,
      is_active boolean, is_private boolean);
    create table public.unified_tags (id uuid, slug text, status text);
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
       ($1, $2, 'friend', 'accepted'), ($3, $1, 'block', 'accepted'), ($1, $4, 'block', 'accepted')`,
    [VIEWER, MEMBERS.friend[0], MEMBERS.blocked[0], MEMBERS.blockedByViewer[0]],
  );
  await db.query('update public.profiles set is_test_account=true where user_id=$1', [
    MEMBERS.testAccount[0],
  ]);
  await db.query('update public.profiles set social_accounts=$2 where user_id=$1', [
    MEMBERS.malformedSocial[0],
    JSON.stringify({ invalid: 'DO_NOT_LEAK_SYNTHETIC_JSON' }),
  ]);
  await db.exec(readFileSync(resolve(DIR, FILE), 'utf8'));
});
afterAll(() => db?.close());

const as = async (
  uid: string,
  role: 'authenticated' | 'anon' | 'service_role' = 'authenticated',
) => {
  await db.exec('reset role');
  await db.query(`select set_config('test.uid', $1, false)`, [uid]);
  await db.exec(`set role ${role}`);
};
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
    expect(await found(null, 'x'.repeat(201))).toEqual([]);
  });

  it('holds a single malformed setting without exposing its raw value or suppressing safe results', async () => {
    await as(VIEWER);
    const result = await db.query<Row>('select * from public.member_card_details($1::uuid[])', [
      [MEMBERS.malformedPrivacy[0], MEMBERS.malformedSocial[0], MEMBERS.stranger[0]],
    ]);
    expect(result.rows.map((r) => r.user_id)).toEqual([MEMBERS.stranger[0]]);
    expect(await found(null, 'Nurse')).toEqual(JOB_VISIBLE);
  });

  it('cannot infer a hidden detail through the cap: hidden raw matches do not crowd out a visible member', async () => {
    await db.exec('reset role');
    // A known visible older match, with 301 newer profiles that have the same
    // sensitive raw values but whose interests/identity are friends-only.
    await db.exec(`insert into public.profiles
      (user_id,created_at,privacy_settings,gender_identity,occupation,education)
      select ('00000000-0000-0000-0000-'||lpad((5000+i)::text,12,'0'))::uuid,
        '2090-01-01'::timestamptz,'{"identity_visibility":"friends","interests_visibility":"private"}',
        'Non-binary','Nurse','PhD' from generate_series(1,301) i`);
    await as(VIEWER);
    const before = await found(null, 'Nurse');
    const beforeGender = await found('Non-binary', null, 'PhD');
    expect(before).toEqual(JOB_VISIBLE);
    expect(beforeGender).toEqual(['friend', 'sharesGender']);
    // Change *only* values nobody is allowed to see. Observable results must
    // remain identical, not reveal the changed hidden cohort.
    await db.exec('reset role');
    await db.exec(`update public.profiles set occupation='Other',gender_identity='Other',education='Other'
      where user_id::text between '00000000-0000-0000-0000-000000005001'
        and '00000000-0000-0000-0000-000000005301'`);
    await as(VIEWER);
    expect(await found(null, 'Nurse')).toEqual(before);
    expect(await found('Non-binary', null, 'PhD')).toEqual(beforeGender);
  }, 20000);

  it('caps visible matches deterministically even when the newest timestamps tie', async () => {
    await db.exec('reset role');
    await db.exec(`insert into public.profiles (user_id,created_at,privacy_settings,occupation)
      select ('00000000-0000-0000-0000-'||lpad((6000+i)::text,12,'0'))::uuid,
        '2080-01-01'::timestamptz,'{"interests_visibility":"community"}','Visible synthetic job'
        from generate_series(305,1,-1) i`);
    await as(VIEWER);
    const query = async () =>
      (
        await db.query<{ id: string }>('select public.member_ids_by_details(null,$1,null) id', [
          'Visible synthetic job',
        ])
      ).rows.map((r) => r.id);
    const expected = Array.from({ length: 300 }, (_, i) => id(6001 + i));
    expect(await query()).toEqual(expected);
    expect(await query()).toEqual(expected);
  }, 20000);

  it('bounds card lookups to 200 IDs without exposing a blocked or test-account card', async () => {
    await as(VIEWER);
    const unknown = Array.from({ length: 199 }, (_, i) => id(9000 + i));
    const result = await db.query<Row>('select * from public.member_card_details($1::uuid[])', [
      [...unknown, MEMBERS.stranger[0], MEMBERS.friend[0]],
    ]);
    expect(result.rows.map((r) => r.user_id)).toEqual([MEMBERS.stranger[0]]);
  });

  it('returns nothing to a role without a viewer', async () => {
    await as('', 'service_role');
    expect(await shown('pronouns')).toEqual([]);
    expect(await found(null, 'nurse')).toEqual([]);
  });
});

it('only signed-in members may call either function, with no direct helper access', async () => {
  await db.exec('reset role');
  const { rows } = await db.query<{ r: string; ok: boolean }>(`
    select r, has_function_privilege(r, f, 'EXECUTE') as ok
      from unnest(array['anon','authenticated']) r,
           unnest(array['public.member_card_details(uuid[])',
                        'public.member_ids_by_details(text,text,text)']) f`);
  for (const { r, ok } of rows) expect(ok, r).toBe(r === 'authenticated');
  const helper = await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated',
    'api_private.member_directory_safe_profile(uuid)','EXECUTE') ok`);
  expect(helper.rows[0].ok).toBe(false);
  await as('', 'anon');
  await expect(db.query('select public.member_ids_by_details($1)', ['Non-binary'])).rejects.toThrow(
    /permission denied/i,
  );
  await expect(
    db.query('select * from public.member_card_details($1::uuid[])', [[MEMBERS.stranger[0]]]),
  ).rejects.toThrow(/permission denied/i);
  await as(VIEWER);
  expect(await found('Non-binary')).toEqual(['friend', 'sharesGender']);
});
