import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// Standalone SQL regression runner. Dependencies and production backup live
// outside the repository; no production connection, JWT or roles are used.
const modulePath = process.env.REVIEW_PGLITE_MODULE;
assert.ok(modulePath, 'Set REVIEW_PGLITE_MODULE to the pinned isolated PGlite dist/index.js');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const migration = await readFile(new URL('../../supabase/migrations/20261117230414_fix_general_review_resolver_profile.sql', import.meta.url), 'utf8');
const baselinePath = process.env.REVIEW_RESOLVER_BASELINE;
assert.ok(baselinePath, 'Set REVIEW_RESOLVER_BASELINE to review-resolver-production-backup-v469.json');
const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
const functionStart = migration.indexOf('CREATE OR REPLACE FUNCTION api_private.admin_review_action(');
assert.ok(functionStart > 0);
const patchedFunction = migration.slice(functionStart).trimEnd();
const generalBranch = patchedFunction.match(/when 'general-review' then([\s\S]*?)when 'cms-issues' then/)[1];
const lookup = generalBranch.match(/select p\.id into strict v_reviewer_profile_id\s+from public\.profiles p where p\.user_id=auth\.uid\(\);/)[0];
const userId = '00000000-0000-4000-8000-000000000001';
const profileId = '00000000-0000-4000-8000-000000000002';
const otherProfileId = '00000000-0000-4000-8000-000000000003';
const missingUserId = '00000000-0000-4000-8000-000000000004';

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles(id uuid primary key,user_id uuid not null);
    create table public.review_queue(id integer primary key,resolved_by uuid references public.profiles(id));
    insert into public.review_queue(id)values(1);
    create function public.fixture_resolve(p_actor uuid)returns uuid language plpgsql as $fixture$
    declare v_reviewer_profile_id uuid;
    begin
      ${lookup.replace('auth.uid()', 'p_actor')}
      update public.review_queue set resolved_by=v_reviewer_profile_id where id=1;
      return v_reviewer_profile_id;
    end $fixture$;
  `);
  await db.query('insert into public.profiles(id,user_id)values($1,$2)', [profileId,userId]);
  return db;
}

test('only the approved general-review mapping changes in the production function', () => {
  const addedLookup = '    -- resolved_by references profiles.id; the audit actor remains auth.uid().\n'
    + '    select p.id into strict v_reviewer_profile_id\n'
    + '      from public.profiles p where p.user_id=auth.uid();\n';
  const restored = patchedFunction
    .replace('\n v_reviewer_profile_id uuid;', '')
    .replace(addedLookup, '')
    .replace('resolved_by=v_reviewer_profile_id,resolved_at=now()', 'resolved_by=auth.uid(),resolved_at=now()');
  assert.equal(restored, baseline.definition.trimEnd());
  assert.match(migration, new RegExp(baseline.definition_md5));
  assert.equal((migration.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
  assert.doesNotMatch(migration, /\b(?:grant|revoke|drop|alter)\s/i);
});

test('authentication user IDs reproduce the original profile foreign-key error', async () => {
  const db = await fixture();
  try {
    await assert.rejects(db.query('update public.review_queue set resolved_by=$1 where id=1',[userId]), e => e.code === '23503');
    assert.equal((await db.query('select resolved_by from public.review_queue')).rows[0].resolved_by,null);
  } finally { await db.close(); }
});

test('the exact patched lookup stores the distinct existing profile ID', async () => {
  const db = await fixture();
  try {
    const result = await db.query('select public.fixture_resolve($1) resolved_by',[userId]);
    assert.equal(result.rows[0].resolved_by,profileId);
    assert.equal((await db.query('select resolved_by from public.review_queue')).rows[0].resolved_by,profileId);
  } finally { await db.close(); }
});

test('a missing profile fails before changing the finding', async () => {
  const db = await fixture();
  try {
    await assert.rejects(db.query('select public.fixture_resolve($1)',[missingUserId]),e => e.code === 'P0002');
    assert.equal((await db.query('select resolved_by from public.review_queue')).rows[0].resolved_by,null);
  } finally { await db.close(); }
});

test('ambiguous profiles fail before changing the finding', async () => {
  const db = await fixture();
  try {
    await db.query('insert into public.profiles(id,user_id)values($1,$2)',[otherProfileId,userId]);
    await assert.rejects(db.query('select public.fixture_resolve($1)',[userId]),e => e.code === 'P0003');
    assert.equal((await db.query('select resolved_by from public.review_queue')).rows[0].resolved_by,null);
  } finally { await db.close(); }
});
