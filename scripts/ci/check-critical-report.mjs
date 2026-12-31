import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditCriticalSkips } from './check-critical-skips.mjs';

function collect(report) {
  if (!Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length)
    throw new Error('Missing or erroneous Playwright report');
  const tests = new Map();
  function visit(suite, parents = []) {
    const path = [...parents, suite.title];
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        if (
          typeof spec.file !== 'string' ||
          typeof spec.title !== 'string' ||
          !Number.isInteger(spec.line) ||
          !Number.isInteger(spec.column) ||
          typeof test.projectId !== 'string' ||
          typeof test.projectName !== 'string'
        )
          throw new Error('Missing Playwright test identity');
        // JSON reporter merges specs at the same source location across projects;
        // use the project-qualified structural identity, not the first spec.id.
        const key = JSON.stringify([
          test.projectId,
          test.projectName,
          spec.file,
          spec.line,
          spec.column,
          ...path,
          spec.title,
        ]);
        if (tests.has(key)) throw new Error('Duplicate Playwright test identity');
        tests.set(key, { spec, test });
      }
    }
    for (const child of suite.suites || []) visit(child, path);
  }
  for (const suite of report.suites) visit(suite);
  if (!tests.size) throw new Error('Empty Playwright test collection');
  return tests;
}

export function auditReport(collection, report, lane) {
  if (!['primary', 'design', 'entry', 'offscreen', 'taxonomy'].includes(lane))
    throw new Error('Unknown Playwright lane');
  const expected = collect(collection);
  const actual = collect(report);
  if (expected.size !== actual.size || [...expected.keys()].some((key) => !actual.has(key)))
    throw new Error('Executed tests differ from collected test identities');
  const skipped = lane === 'primary' ? auditCriticalSkips(report).length : 0;
  const counts = { expected: 0, flaky: 0, skipped: 0, unexpected: 0 };
  let realtime = 0;
  let auth = 0,
    taxonomy = 0;
  for (const { spec, test } of actual.values()) {
    if (!Object.hasOwn(counts, test.status)) throw new Error('Unknown Playwright test outcome');
    counts[test.status]++;
    const final = test.results?.at(-1);
    if (test.status === 'skipped') {
      if (
        lane !== 'primary' ||
        !spec.file.endsWith('competitions.spec.ts') ||
        !final ||
        final.status !== 'skipped'
      )
        throw new Error('Unexpected Playwright skip');
      continue;
    }
    // Retries/flaky success have always been permitted by existing runner.
    if (
      !['expected', 'flaky'].includes(test.status) ||
      !final ||
      final.status !== 'passed' ||
      test.expectedStatus !== 'passed'
    )
      throw new Error('Incomplete or failed Playwright test: ' + spec.file + ':' + spec.title);
    const file = spec.file.replace(/^e2e\//, '');
    if (
      file === 'messages.spec.ts' &&
      spec.title === 'the inbox realtime channel joins its private topic'
    )
      realtime++;
    if (file === 'auth.setup.ts' && spec.title === 'authenticate as admin') auth++;
    if (lane === 'taxonomy' && file === 'taxonomy-management.spec.ts') {
      const names = new Set(final.attachments?.map((a) => a.name));
      if (!names.has('persisted-record') || !names.has('fixture-cleanup'))
        throw new Error('Missing taxonomy persistence or cleanup evidence');
      taxonomy++;
    }
  }
  if (
    counts.skipped !== skipped ||
    !report.stats ||
    Object.entries(counts).some(([key, value]) => report.stats[key] !== value)
  )
    throw new Error('Playwright report counts disagree with actual test outcomes');
  if ((lane === 'primary' || lane === 'taxonomy') && auth !== 1)
    throw new Error('Missing or duplicate successful admin auth setup');
  if (lane === 'primary' && !realtime) throw new Error('Missing successful private Realtime test');
  if (lane === 'taxonomy' && (taxonomy !== 53 || actual.size !== 54))
    throw new Error('Not all 53 taxonomy mutation cases completed');
  return { collected: expected.size, ...counts };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [lane, collection, report] = process.argv.slice(2);
  console.log(
    JSON.stringify(
      auditReport(
        JSON.parse(readFileSync(collection, 'utf8')),
        JSON.parse(readFileSync(report, 'utf8')),
        lane,
      ),
    ),
  );
}
