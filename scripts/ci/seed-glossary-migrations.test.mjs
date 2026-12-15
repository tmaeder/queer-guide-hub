import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'libpg-query';
import { glossaryMigrationSeedSql } from './seed-glossary-migrations.mjs';

const local = 'postgres://postgres@127.0.0.1:54322/postgres';
const migration = (rows) => '$vocabulary$' + JSON.stringify(rows) + '$vocabulary$';
const tag = { slug: 'ci-rope', name: "CI rope's name", expected_id: '81ea1ef2-bcc2-46ba-b27b-082369d7cea1', adult: true };

test('glossary fixtures refuse production and missing database URLs', () => {
  for (const url of [undefined, 'postgres://example.org/postgres']) {
    assert.throws(() => glossaryMigrationSeedSql(url, []));
  }
});

test('seed only known canonical dependencies without publishing or replacing existing rows', async () => {
  const sql = glossaryMigrationSeedSql(local, [migration([tag, { slug: 'new-term' }]), migration([tag])]);
  assert.equal(sql.match(/81ea1ef2-bcc2-46ba-b27b-082369d7cea1/g).length, 1);
  assert.doesNotMatch(sql, /new-term|\bupdate\b|\bdelete\b|knowledge_published_at|long_description/);
  assert.match(sql, /where t.slug=n.slug or t.id=n.id/);
  assert.match(sql, /'deprecated',now\(\),false,'utility',false/);
  assert.match(sql, /CI rope''s name/);
  assert.match(sql, /"adult":true/);
  assert.match(sql, /false,n.adult,n.adult/);
  await parse(sql);
});

test('conflicting captured identities and missing vocabulary fail visibly', () => {
  assert.throws(() => glossaryMigrationSeedSql(local, [migration([tag, { ...tag, expected_id: 'other-id' }])]), /Conflicting/);
  assert.throws(() => glossaryMigrationSeedSql(local, ['select 1']), /no vocabulary/);
});
