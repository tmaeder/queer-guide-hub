/**
 * "49 030 ..." was stored as +49 49030 ... Runs the real canonicalize_phone,
 * its rules and the migration in PGlite.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf8');
const BASE = read('99991790877996_phone_canonical_e164.sql');
const MIGRATION = read('99991798587839_phone_repeated_calling_code.sql');

let db: PGlite;
const phone = async (raw: string, country: string | null = 'DE') =>
  (
    await db.query<{ e: string | null }>(`select public.canonicalize_phone($1, $2)->>'e164' e`, [
      raw,
      country,
    ])
  ).rows[0].e;
const migrate = () => db.exec(`begin; ${MIGRATION} commit;`);

/** Numbers whose reading must not change, with their result before the migration. */
const UNCHANGED = [
  '030 23638818',
  '+49 30 23638818',
  '+49 (0)30 23638818',
  '+49 030 23638818',
  '0049 30 23638818',
  '0049 030 23638818',
  // Real 0490x area codes, also with long extensions.
  '04902 912345',
  '4902 912345',
  '+49 4902 912345',
  '+494902912345',
  '+494902123456789',
  '04902 123456789',
  // No separator after 49: ambiguous, so not touched.
  '4903023638818',
  '+494903023638818',
  // A separator can split a real area code. Preserve both interpretations
  // unless the trunk is explicit or the old subscriber would start with 0.
  '49 02 912345',
  '+49 49 02 912345',
  '0049 49 02 912345',
  '+49 49 03 912345',
  '49 032 12345678',
  '+49 49 032 12345678',
  '+49 49 031 12345678',
  // The new branch must not create a newly overlong E.164 result.
  '49 030 1234567890123',
  '+49 49 030 1234567890123',
  // Too long or too short to be a number.
  '49 030 123456789012345',
  '49 030',
];
const before = new Map<string, string | null>();

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(
    BASE.slice(0, BASE.indexOf('create or replace function public.phone_canonical_guard')),
  );
  // The defect exists before the migration, so the assertions below prove the fix.
  expect(await phone('49 030 23638818')).toBe('+494903023638818');
  for (const raw of UNCHANGED) before.set(raw, await phone(raw));
  await migrate();
}, 60_000);

describe('repeated German calling code', () => {
  it.each([
    ['49 030 23638818', '+493023638818'],
    ['49 (0)30 23638818', '+493023638818'],
    ['+49 49 (0)211 12345678', '+4921112345678'],
    ['49 (0)3212345678', '+493212345678'],
    ['49 0 30 23638818', '+493023638818'],
    ['49-030-23638818', '+493023638818'],
    ['49/0172/8121643', '+491728121643'],
    ['49 04902 912345', '+494902912345'],
    ['+49 49 030 23638818', '+493023638818'],
    ['0049 49 030 23638818', '+493023638818'],
  ])('%s becomes %s', async (raw, want) => {
    expect(await phone(raw)).toBe(want);
  });

  it.each(UNCHANGED)('reads %s as before', async (raw) => {
    expect(await phone(raw)).toBe(before.get(raw));
  });

  it('applies to German rows only when there is no plus', async () => {
    expect(await phone('49 030 23638818', 'CH')).not.toBe('+493023638818');
    expect(await phone('+49 49 030 23638818', 'CH')).toBe('+493023638818');
  });

  it('can run twice', async () => {
    await expect(migrate()).resolves.toBeDefined();
  });
});
