import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'libpg-query';
import { milestoneLawsMigrationSeedSql } from './seed-milestone-laws-migration.mjs';

test('milestone migration fixtures reject nonlocal and missing database targets', () => {
  for (const url of [undefined, 'postgres://example.org/postgres', 'postgres://xqeacpakadqfxjxjcewc.supabase.co/postgres']) {
    assert.throws(() => milestoneLawsMigrationSeedSql(url));
  }
});

test('fixtures cover every historical batch dependency without pre-filling the result or overwriting rows', async () => {
  const historical = readFileSync(new URL('../../supabase/migrations/99991795947806_milestone_what_changed_batch5_laws.sql', import.meta.url), 'utf8');
  const slugs = new Set([...historical.matchAll(/'([a-z0-9-]+-\d{4}-\d{2}-\d{2})'/g)].map((match) => match[1]));
  const sql = milestoneLawsMigrationSeedSql('postgres://postgres@127.0.0.1:54322/postgres');
  assert.equal(slugs.size, 14);
  for (const slug of slugs) assert.ok(sql.includes(`'${slug}'`), `Missing ${slug}`);
  assert.match(sql, /on conflict\(slug\) do nothing/);
  assert.doesNotMatch(sql, /what_changed|\bsources\b|\bupdate\b|\bdelete\b/i);
  assert.match(sql, /'draft',true,false/);
  await parse(sql);
});
