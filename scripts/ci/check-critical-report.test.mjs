import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditReport } from './check-critical-report.mjs';

function spec(file, title, index, projectName, status = 'expected', attachments = []) {
  const finalStatus =
    status === 'skipped' ? 'skipped' : status === 'unexpected' ? 'failed' : 'passed';
  return {
    file,
    title,
    line: index + 1,
    column: 1,
    id: 'opaque-' + index,
    tests: [
      {
        projectId: projectName,
        projectName,
        status,
        expectedStatus: status === 'skipped' ? 'skipped' : 'passed',
        results: [
          ...(status === 'flaky' ? [{ status: 'failed', retry: 0 }] : []),
          {
            status: finalStatus,
            retry: status === 'flaky' ? 1 : 0,
            attachments,
          },
        ],
      },
    ],
  };
}
function report(specs) {
  const stats = { expected: 0, flaky: 0, skipped: 0, unexpected: 0 };
  for (const s of specs) for (const t of s.tests) stats[t.status]++;
  return {
    errors: [],
    suites: [{ title: 'file suites', specs, suites: [] }],
    stats,
  };
}
const auth = () => spec('auth.setup.ts', 'authenticate as admin', 0, 'setup');
const ok = () => spec('other.spec.ts', 'ordinary spec', 1, 'chromium');
const skip = () =>
  spec(
    'competitions.spec.ts',
    'a crawler is served real prose, not an empty shell',
    2,
    'chromium',
    'skipped',
  );
const realtime = (status = 'expected') =>
  spec(
    'messages.spec.ts',
    'the inbox realtime channel joins its private topic',
    3,
    'chromium',
    status,
  );
const primary = () => report([auth(), ok(), skip(), realtime()]);
test('private Realtime cannot be omitted or skipped', () => {
  for (const x of [report([auth(), ok()]), report([auth(), realtime('skipped')])])
    assert.throws(() => auditReport(x, x, 'primary'), /Realtime|skip/);
});
const clone = structuredClone;
test('primary complete and exactly permitted skip', () =>
  assert.equal(auditReport(primary(), primary(), 'primary').skipped, 1));
test('allows the crawler test to pass', () => {
  const x = primary();
  x.suites[0].specs[2].tests[0].status = 'expected';
  x.suites[0].specs[2].tests[0].expectedStatus = 'passed';
  x.suites[0].specs[2].tests[0].results[0].status = 'passed';
  x.stats.skipped--;
  x.stats.expected++;
  assert.equal(auditReport(primary(), x, 'primary').expected, 4);
});
test('ordinary skip rejected', () =>
  assert.throws(
    () =>
      auditReport(
        report([auth(), ok()]),
        report([auth(), spec('other.spec.ts', 'ordinary spec', 1, 'chromium', 'skipped')]),
        'primary',
      ),
    /Unjustified/,
  ));
test('missing report structure', () =>
  assert.throws(() => auditReport(primary(), {}, 'primary'), /report/));
test('empty report', () =>
  assert.throws(() => auditReport(report([]), report([]), 'design'), /Empty/));
test('missing executed test', () =>
  assert.throws(() => auditReport(primary(), report([auth(), ok()]), 'primary'), /identities/));
test('same count wrong identity', () =>
  assert.throws(
    () =>
      auditReport(
        report([ok()]),
        report([spec('other.spec.ts', 'different title', 1, 'chromium')]),
        'design',
      ),
    /identities/,
  ));
test('different project despite same file/title/position', () =>
  assert.throws(
    () =>
      auditReport(
        report([ok()]),
        report([spec('other.spec.ts', 'ordinary spec', 1, 'setup')]),
        'design',
      ),
    /identities/,
  ));
test('duplicate test identities fail', () =>
  assert.throws(
    () => auditReport(report([ok(), ok()]), report([ok(), ok()]), 'design'),
    /Duplicate/,
  ));
test('expected auth missing despite equal collection', () =>
  assert.throws(() => auditReport(report([ok()]), report([ok()]), 'primary'), /auth/));
test('runner errors rejected', () => {
  const x = primary();
  x.errors.push({ message: 'synthetic' });
  assert.throws(() => auditReport(primary(), x, 'primary'), /erroneous/);
});
test('unexpected failure rejected', () =>
  assert.throws(
    () =>
      auditReport(
        report([ok()]),
        report([spec('other.spec.ts', 'ordinary spec', 1, 'chromium', 'unexpected')]),
        'design',
      ),
    /failed/,
  ));
test('no result means incomplete', () => {
  const x = report([ok()]);
  x.suites[0].specs[0].tests[0].results = [];
  assert.throws(() => auditReport(report([ok()]), x, 'entry'), /Incomplete/);
});
test('interrupted final result rejected', () => {
  const x = report([ok()]);
  x.suites[0].specs[0].tests[0].results[0].status = 'interrupted';
  assert.throws(() => auditReport(report([ok()]), x, 'offscreen'), /Incomplete/);
});
test('flaky success retains existing retry semantics', () =>
  assert.equal(
    auditReport(
      report([ok()]),
      report([spec('other.spec.ts', 'ordinary spec', 1, 'chromium', 'flaky')]),
      'entry',
    ).flaky,
    1,
  ));
test('inconsistent stats rejected', () => {
  const x = primary();
  x.stats.expected = 300;
  assert.throws(() => auditReport(primary(), x, 'primary'), /counts/);
});
test('known primary skip is not allowed in design', () =>
  assert.throws(() => auditReport(report([skip()]), report([skip()]), 'design'), /Unexpected/));
test('unknown lane rejected', () =>
  assert.throws(() => auditReport(primary(), primary(), 'other'), /Unknown/));
const tax = () =>
  report([
    spec('auth.setup.ts', 'authenticate as admin', 0, 'taxonomy-auth'),
    ...Array.from({ length: 53 }, (_, i) =>
      spec('taxonomy-management.spec.ts', 'family ' + i, i + 1, 'taxonomy-chromium', 'expected', [
        { name: 'persisted-record' },
        { name: 'fixture-cleanup' },
      ]),
    ),
  ]);
test('all taxonomy cases plus auth and evidence', () =>
  assert.equal(auditReport(tax(), tax(), 'taxonomy').expected, 54));
test('taxonomy missing cleanup attachment rejected', () => {
  const x = tax();
  x.suites[0].specs[1].tests[0].results[0].attachments.pop();
  assert.throws(() => auditReport(tax(), x, 'taxonomy'), /cleanup evidence/);
});
test('taxonomy missing persistence attachment rejected', () => {
  const x = tax();
  x.suites[0].specs[1].tests[0].results[0].attachments.shift();
  assert.throws(() => auditReport(tax(), x, 'taxonomy'), /persistence/);
});
test('taxonomy lower collection identical to run still rejected', () => {
  const x = tax();
  x.suites[0].specs.pop();
  x.stats.expected--;
  assert.throws(() => auditReport(x, clone(x), 'taxonomy'), /53 taxonomy/);
});
test('taxonomy skip rejected', () => {
  const x = tax();
  x.suites[0].specs[1].tests[0].status = 'skipped';
  x.suites[0].specs[1].tests[0].results[0].status = 'skipped';
  x.stats.expected--;
  x.stats.skipped++;
  assert.throws(() => auditReport(tax(), x, 'taxonomy'), /Unexpected/);
});
test('collection itself can have empty results; only identities matter', () => {
  const x = primary();
  for (const s of x.suites[0].specs) for (const t of s.tests) t.results = [];
  assert.equal(auditReport(x, primary(), 'primary').collected, 4);
});
