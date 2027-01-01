// Runs the real table migration and the owner-only change in PGlite, under RLS.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const read = (suffix: string) =>
  readFileSync(
    resolve(
      dir,
      readdirSync(dir).find((f) => f.endsWith(suffix))!,
    ),
    'utf8',
  );

const OWNER = '00000000-0000-4000-8000-000000000001';
const PRIVATE_OWNER = '00000000-0000-4000-8000-000000000002';
const OTHER = '00000000-0000-4000-8000-000000000003';

let db: PGlite;
const as = async (role: 'anon' | 'authenticated', uid: string, sql: string) => {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role ${role};`);
  try {
    return (await db.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await db.exec('reset role;');
  }
};
const rpc = (id: string) => `select * from public.get_member_body_profile('${id}')`;

describe('clothing sizes are readable by their owner only', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      grant usage on schema public, auth to anon, authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    `);
    await db.exec(read('_user_body_profile.sql'));
    await db.exec(`
      insert into auth.users values ('${OWNER}'), ('${PRIVATE_OWNER}'), ('${OTHER}');
      insert into public.user_body_profile (user_id, height_cm, size_top, visibility) values
        ('${OWNER}', 180, 'XL', 'members'), ('${PRIVATE_OWNER}', 170, 'S', 'private');
    `);
    // Control: before the change another member really could read the size.
    const before = await as(
      'authenticated',
      OTHER,
      'select size_top from public.user_body_profile',
    );
    expect(before).toEqual([{ size_top: 'XL' }]);
    await db.exec(read('_body_profile_sizes_owner_only.sql'));
  }, 60_000);

  afterAll(() => db?.close());

  it('gives another member no row from the table', async () => {
    expect(await as('authenticated', OTHER, 'select * from public.user_body_profile')).toEqual([]);
  });

  it('gives another member the shared fields without sizes', async () => {
    const [row] = await as('authenticated', OTHER, rpc(OWNER));
    expect(row.height_cm).toBe(180);
    expect(Object.keys(row).filter((k) => k.startsWith('size_'))).toEqual([]);
  });

  it('keeps a private profile private', async () => {
    expect(await as('authenticated', OTHER, rpc(PRIVATE_OWNER))).toEqual([]);
  });

  it('refuses anonymous and identity-less callers', async () => {
    await expect(as('anon', '', rpc(OWNER))).rejects.toThrow(/permission denied/);
    expect(await as('authenticated', '', rpc(OWNER))).toEqual([]);
  });

  it('still lets the owner read and change their sizes', async () => {
    const rows = await as(
      'authenticated',
      OWNER,
      `update public.user_body_profile set size_top = 'L' where user_id = '${OWNER}' returning size_top`,
    );
    expect(rows).toEqual([{ size_top: 'L' }]);
  });
});
