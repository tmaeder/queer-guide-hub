import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const requiredFiles = new Set([
  'e2e/auth.setup.ts',
  'e2e/a11y-admin.spec.ts',
  'e2e/a11y-events.spec.ts',
  'e2e/a11y-header.spec.ts',
  'e2e/a11y-dialogs.spec.ts',
  'e2e/focus-visible.spec.ts',
]);
const authKey = 'e2e/auth.setup.ts:authenticate as admin';
const autocompleteKey = 'e2e/a11y-dialogs.spec.ts:search suggestions popover';
const allowed = new Map([
  [
    'e2e/a11y-dialogs.spec.ts:cookie/consent banner (if present) has accessible name',
    'No consent banner currently shown.',
  ],
]);

export function auditA11yLocalReport(report) {
  if (!report || !Array.isArray(report.suites) || report.errors?.length) {
    throw new Error('Missing or failed local a11y report');
  }
  const seen = new Set();
  const passed = new Set();
  const skipped = [];
  let authPasses = 0;
  function visit(suite) {
    for (const spec of suite.specs || []) {
      const file = spec.file.startsWith('e2e/') ? spec.file : 'e2e/' + spec.file;
      if (!requiredFiles.has(file)) throw new Error('Unexpected a11y test file: ' + file);
      const key = file + ':' + spec.title;
      for (const test of spec.tests || []) {
        seen.add(file);
        if (test.status === 'skipped') {
          const reason = allowed.get(key);
          const annotations = [
            ...(test.annotations || []),
            ...(test.results || []).flatMap((result) => result.annotations || []),
          ];
          if (!reason || !annotations.some((a) => a.type === 'skip' && a.description === reason)) {
            throw new Error('Unexpected local a11y skip: ' + key);
          }
          skipped.push({ file, title: spec.title, reason });
          continue;
        }
        // Keep the existing Playwright retry contract. A skipped, failed or
        // absent final result cannot pass this prerequisite.
        if (
          !['expected', 'flaky'].includes(test.status) ||
          test.results?.at(-1)?.status !== 'passed'
        ) {
          throw new Error('Local a11y test did not finish successfully: ' + key);
        }
        passed.add(key);
        if (key === authKey) authPasses++;
      }
    }
    for (const child of suite.suites || []) visit(child);
  }
  visit(report);
  for (const file of requiredFiles) {
    if (!seen.has(file)) throw new Error('Missing local a11y test file: ' + file);
  }
  if (authPasses !== 1) throw new Error('Local a11y auth setup must pass exactly once');
  if (!passed.has(autocompleteKey)) throw new Error('Local search popover test must pass');
  return { passed: passed.size, justified_skips: skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(
    JSON.stringify(
      auditA11yLocalReport(JSON.parse(readFileSync(process.argv[2], 'utf8'))),
      null,
      2,
    ),
  );
}
