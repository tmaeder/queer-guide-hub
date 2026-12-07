import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// These require services absent from vite preview / the isolated REST snapshot.
const allowed = new Map([
  ['e2e/competitions.spec.ts:a crawler is served real prose, not an empty shell', 'Cloudflare Pages crawler response; verified live'],
  ['e2e/messages.spec.ts:the inbox realtime channel joins its private topic', 'Hosted private realtime channel; verified live'],
]);
export function auditCriticalSkips(report) {
  const skipped = [];
  function visit(suite) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        if (test.status === 'skipped') {
          const file = spec.file.startsWith('e2e/') ? spec.file : 'e2e/' + spec.file;
          const key = file + ':' + spec.title;
          if (!allowed.has(key)) throw new Error('Unjustified critical-path skip: ' + key);
          skipped.push({ file, title: spec.title, reason: allowed.get(key) });
        }
      }
    }
    for (const child of suite.suites || []) visit(child);
  }
  visit(report);
  return skipped;
}

export function auditProductionServices(report) {
  const required = new Set([...allowed.keys(), 'e2e/auth.setup.ts:authenticate as admin']);
  const passed = [];
  if (report.errors?.length) throw new Error('Production service runner reported errors');
  function visit(suite) {
    for (const spec of suite.specs || []) {
      const file = spec.file.startsWith('e2e/') ? spec.file : 'e2e/' + spec.file;
      const key = file + ':' + spec.title;
      for (const test of spec.tests || []) {
        if (!required.delete(key)) throw new Error('Unexpected or duplicate production test: ' + key);
        if (test.status !== 'expected' || test.results?.length !== 1 ||
            test.results[0].status !== 'passed' || test.results[0].retry !== 0)
          throw new Error('Production test must pass without skips or retries: ' + key);
        passed.push(key);
      }
    }
    for (const child of suite.suites || []) visit(child);
  }
  visit(report);
  if (required.size) throw new Error('Missing production tests: ' + [...required].join(', '));
  return passed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(process.argv.includes('--production')
    ? { production_passed: auditProductionServices(JSON.parse(readFileSync(process.argv[2], 'utf8'))) }
    : { justified_skips: auditCriticalSkips(JSON.parse(readFileSync(process.argv[2], 'utf8'))) }, null, 2));
