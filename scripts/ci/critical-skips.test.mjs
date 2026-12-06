import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditCriticalSkips, auditProductionServices } from './check-critical-skips.mjs';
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

function productionReport() {
  return { suites: [{ suites: [
    spec('auth.setup.ts', 'authenticate as admin', 'expected'),
    spec('competitions.spec.ts', 'a crawler is served real prose, not an empty shell', 'expected'),
    spec('messages.spec.ts', 'the inbox realtime channel joins its private topic', 'expected'),
  ].map((suite) => {
    suite.specs[0].tests[0].results = [{ status: 'passed', retry: 0 }];
    return suite;
  }) }] };
}

test('production requires authentication and both exact service tests passing once', () => {
  assert.equal(auditProductionServices(productionReport()).length, 3);
  assert.throws(() => auditProductionServices({}), /Missing production tests/);
  const missing = productionReport();
  missing.suites[0].suites.pop();
  assert.throws(() => auditProductionServices(missing), /Missing production tests/);
  const duplicate = productionReport();
  duplicate.suites[0].suites.push(duplicate.suites[0].suites[1]);
  assert.throws(() => auditProductionServices(duplicate), /duplicate production test/);
  const wrongFile = productionReport();
  wrongFile.suites[0].suites[1].specs[0].file = 'other.spec.ts';
  assert.throws(() => auditProductionServices(wrongFile), /Unexpected/);
});

test('production rejects skipped auth or services, failures, retries and runner errors', () => {
  for (const index of [0, 1, 2]) {
    for (const status of ['skipped', 'unexpected', 'flaky']) {
      const report = productionReport();
      report.suites[0].suites[index].specs[0].tests[0].status = status;
      assert.throws(() => auditProductionServices(report), /must pass/);
    }
  }
  for (const results of [[], [{ status: 'failed', retry: 0 }],
    [{ status: 'passed', retry: 1 }], [{ status: 'failed', retry: 0 }, { status: 'passed', retry: 1 }]]) {
    const report = productionReport();
    report.suites[0].suites[2].specs[0].tests[0].results = results;
    assert.throws(() => auditProductionServices(report), /must pass/);
  }
  assert.throws(() => auditProductionServices({ ...productionReport(), errors: [{ message: 'worker crashed' }] }), /runner reported errors/);
});
