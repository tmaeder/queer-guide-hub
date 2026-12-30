import test from 'node:test';
import assert from 'node:assert/strict';
import { auditA11yLocalReport } from './check-a11y-local-report.mjs';

const records = [
  ['auth.setup.ts', 'authenticate as admin'],
  ['a11y-admin.spec.ts', 'admin shell exposes a skip link to main content'],
  ['a11y-events.spec.ts', '/events has no serious/critical axe violations'],
  ['a11y-header.spec.ts', 'no serious/critical violations inside header'],
  ['a11y-dialogs.spec.ts', 'search suggestions popover'],
  ['focus-visible.spec.ts', 'focused buttons on /trips have a visible outline'],
];

function report() {
  return {
    errors: [],
    suites: records.map(([file, title]) => ({
      specs: [{ file, title, tests: [{ status: 'expected', results: [{ status: 'passed' }] }] }],
    })),
  };
}

test('requires all six files, passing auth and actual search popover', () => {
  assert.equal(auditA11yLocalReport(report()).passed, 6);
  for (const index of [0, 1, 4]) {
    const missing = report();
    missing.suites.splice(index, 1);
    assert.throws(() => auditA11yLocalReport(missing), /Missing local a11y test file/);
  }
  const failed = report();
  failed.suites[0].specs[0].tests[0].results = [{ status: 'failed' }];
  assert.throws(() => auditA11yLocalReport(failed), /did not finish successfully/);
});

test('denies auth/admin and search skips, even if a legacy reason is supplied', () => {
  for (const index of [0, 1, 4]) {
    const skipped = report();
    skipped.suites[index].specs[0].tests[0] = {
      status: 'skipped',
      annotations: [{ type: 'skip', description: 'No consent banner currently shown.' }],
      results: [{ status: 'skipped' }],
    };
    assert.throws(() => auditA11yLocalReport(skipped), /Unexpected local a11y skip/);
  }
});

test('only the existing exact conditional consent banner skip is justified', () => {
  const value = report();
  const cookie = {
    file: 'e2e/a11y-dialogs.spec.ts',
    title: 'cookie/consent banner (if present) has accessible name',
    tests: [
      {
        status: 'skipped',
        annotations: [{ type: 'skip', description: 'No consent banner currently shown.' }],
        results: [{ status: 'skipped' }],
      },
    ],
  };
  value.suites[4].specs.push(cookie);
  assert.equal(auditA11yLocalReport(value).justified_skips.length, 1);
  cookie.tests[0].annotations = [];
  assert.throws(() => auditA11yLocalReport(value), /Unexpected local a11y skip/);
});

test('keeps existing retries but denies missing final results and report errors', () => {
  const value = report();
  value.suites[2].specs[0].tests[0] = {
    status: 'flaky',
    results: [{ status: 'failed' }, { status: 'passed' }],
  };
  assert.equal(auditA11yLocalReport(value).passed, 6);
  value.suites[2].specs[0].tests[0].results.pop();
  assert.throws(() => auditA11yLocalReport(value), /did not finish successfully/);
  assert.throws(
    () => auditA11yLocalReport({ errors: ['failure'], suites: [] }),
    /Missing or failed/,
  );
});
