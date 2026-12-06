import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditCriticalSkips } from './check-critical-skips.mjs';
import { inboxFixtureSql } from './seed-inbox-fixtures.mjs';

const spec = (file, title, status = 'skipped') => ({ specs: [{ file, title, tests: [{ status }] }] });
test('only the exact service-dependent tests may skip, including nested suites', () => {
  const report = { suites: [spec('messages.spec.ts', 'the inbox realtime channel joins its private topic'),
    { suites: [spec('e2e/competitions.spec.ts', 'a crawler is served real prose, not an empty shell')] }] };
  assert.equal(auditCriticalSkips(report).length, 2);
  assert.throws(() => auditCriticalSkips(spec('messages.spec.ts', 'required fixture missing')), /Unjustified/);
  assert.throws(() => auditCriticalSkips(spec('other.spec.ts', 'the inbox realtime channel joins its private topic')), /Unjustified/);
  assert.deepEqual(auditCriticalSkips(spec('messages.spec.ts', 'ordinary test', 'expected')), []);
});

test('inbox seeds reject remote databases and SQL-shaped owner IDs', () => {
  const env = { DB_URL: 'postgresql://postgres:local@127.0.0.1:54322/postgres', E2E_INBOX_OWNER_ID: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
  assert.throws(() => inboxFixtureSql({ ...env, DB_URL: 'postgresql://db.example.com/postgres' }));
  assert.throws(() => inboxFixtureSql({ ...env, E2E_INBOX_OWNER_ID: "'; drop table profiles;--" }));
  const sql = inboxFixtureSql(env);
  assert(sql.includes(env.E2E_INBOX_OWNER_ID));
  assert(sql.includes('session_replication_role = replica'));
  assert(sql.includes('E2E seeded inbound — open me'));
  assert(sql.includes('Seeded E2E partner message'));
  assert(sql.includes('E2E seeded alert'));
});
