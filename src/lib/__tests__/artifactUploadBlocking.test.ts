import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/**
 * One rule for every `actions/upload-artifact` step in the repo:
 *
 *   A REPORT is non-blocking. A DELIVERABLE is not.
 *
 * A report is a diagnostic written after the assertions have already run — a
 * coverage summary, a Playwright HTML report, a Lighthouse JSON dump. If
 * GitHub cannot store it, the job still learned everything it was there to
 * learn, so failing the check reports a green test run as red. That is not
 * hypothetical: on 2026-09-08 the artifact service returned
 * `403 Forbidden: Error from intermediary` on FinalizeArtifact three times
 * across two jobs — after `19 passed`, and after a Lighthouse score of 100
 * against a >= 95 gate — and blocked a PR with auto-merge enabled. A re-run
 * reproduced it, so it was not a flake.
 *
 * A deliverable is the opposite: another job downloads it (`dist-static`) or the artifact IS the output the workflow exists to produce
 * (the extension zips, generated visual baselines, a POI match result).
 * Tolerating a failed upload there hides a real breakage — a downstream job
 * that finds nothing to download, or a "successful" run that shipped nothing.
 *
 * THE DELIVERABLE HALF IS THE LOAD-BEARING ONE. Making reports non-blocking is
 * easy to get right; quietly extending it to `dist` is the change that would
 * turn a broken build into a green tick, so this asserts BOTH directions.
 */

const WORKFLOWS = join(process.cwd(), '.github', 'workflows');

/** Artifacts that are consumed downstream, or that ARE the workflow's output. */
const DELIVERABLES = [
  'dist',
  'extension-dist',
  'queer-guide-extension',
  'linux-visual-baselines',
  'unit-test-shard-', // required native results consumed by the combined test gate
];

interface Upload {
  file: string;
  name: string;
  nonBlocking: boolean;
}

/**
 * Keep the repository-wide upload scanner unchanged. The targeted a11y
 * regression below parses its job/step structure to prove build ownership.
 */
function uploadSteps(): Upload[] {
  const out: Upload[] = [];
  for (const file of readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f))) {
    const lines = readFileSync(join(WORKFLOWS, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/uses:\s*actions\/upload-artifact@/.test(line)) return;
      const indent = line.search(/\S/);
      // The step runs to the next line at or below this step's indentation
      // that opens a new list item.
      let end = i + 1;
      while (end < lines.length) {
        const l = lines[end];
        if (l.trim() && l.search(/\S/) <= indent && /^\s*-\s/.test(l)) break;
        if (l.trim() && l.search(/\S/) < indent) break;
        end++;
      }
      // Include the two lines above: `- if:` / `- uses:` may carry the dash.
      const block = lines.slice(Math.max(0, i - 2), end).join('\n');
      const nameMatch = /^\s*name:\s*(.+)$/m.exec(block);
      out.push({
        file,
        name: nameMatch ? nameMatch[1].trim() : '(unnamed)',
        nonBlocking: /^\s*continue-on-error:\s*true\s*$/m.test(block),
      });
    });
  }
  return out;
}

const isDeliverable = (name: string) => DELIVERABLES.some((d) => name.startsWith(d));

type A11yStep = {
  uses?: string;
  name?: string;
  run?: string;
  if?: string;
  'continue-on-error'?: boolean | string;
};
type A11yJob = { steps: A11yStep[]; 'continue-on-error'?: boolean | string };
type A11yWorkflow = { jobs: Record<string, A11yJob> };

const readA11y = () => parse(readFileSync(join(WORKFLOWS, 'a11y.yml'), 'utf8')) as A11yWorkflow;
const lighthouseShards = ['lighthouse-a', 'lighthouse-b', 'lighthouse-c'];
const browserJobs = ['axe-playwright', 'axe-route-sweep', ...lighthouseShards];

function assertIndependentA11yBuilds(workflow: A11yWorkflow) {
  // The isolated backend URL and credentials differ per runner. A shared
  // dist artifact would embed another runner's backend or the production default.
  for (const [jobName, job] of Object.entries(workflow.jobs)) {
    if (job.steps.some((step) => /actions\/download-artifact@/.test(step.uses ?? ''))) {
      throw new Error(`${jobName}: a11y must not download a shared build artifact`);
    }
  }
  for (const jobName of browserJobs) {
    const job = workflow.jobs[jobName];
    if (!job) throw new Error(`${jobName}: browser job missing`);
    const { steps } = job;
    const checkout = steps.findIndex((s) => /^actions\/checkout@/.test(s.uses ?? ''));
    const localdb = steps.findIndex((s) => s.uses === './.github/actions/local-snapshot-db');
    const build = steps.findIndex((s) => s.name === 'Build against the local database');
    const serve = steps.findIndex((s) => s.name === 'Serve dist on :4173');
    if (!(checkout >= 0 && checkout < localdb && localdb < build && build < serve)) {
      throw new Error(`${jobName}: must checkout, prepare local DB, build and serve in that order`);
    }
    const buildRun = steps[build].run?.split('\n').map((line) => line.trim()) ?? [];
    const guard = buildRun.indexOf('test "${{ steps.localdb.outputs.mode }}" = local');
    const preflight = buildRun.indexOf('node scripts/ci/local-test-backend.mjs test');
    const compile = buildRun.indexOf('npm run build');
    if (!(guard >= 0 && guard < preflight && preflight < compile)) {
      throw new Error(`${jobName}: build must use the validated local backend`);
    }
    const condition =
      jobName === 'axe-playwright' ? "needs.changes.outputs.relevant == 'true'" : undefined;
    for (const i of [checkout, localdb, build, serve]) {
      if (steps[i].if !== condition) {
        throw new Error(`${jobName}: required local build step can be skipped`);
      }
      if (steps[i]['continue-on-error'] !== undefined && steps[i]['continue-on-error'] !== false) {
        throw new Error(`${jobName}: local build steps must remain blocking`);
      }
    }
    if (job['continue-on-error'] !== undefined && job['continue-on-error'] !== false) {
      throw new Error(`${jobName}: local browser job must remain blocking`);
    }
  }
}

describe('upload-artifact blocking policy', () => {
  const uploads = uploadSteps();

  it('finds every upload step in the repo', () => {
    // A guard that silently matches nothing passes forever.
    expect(uploads.length).toBeGreaterThanOrEqual(10);
    expect(uploads.some((u) => u.file === 'a11y.yml')).toBe(true);
  });

  it('covers both sides of the rule, so neither branch is vacuous', () => {
    expect(uploads.filter((u) => isDeliverable(u.name)).length).toBeGreaterThan(0);
    expect(uploads.filter((u) => !isDeliverable(u.name)).length).toBeGreaterThan(0);
  });

  it('never blocks a job on storing a diagnostic report', () => {
    const blocking = uploads.filter((u) => !isDeliverable(u.name) && !u.nonBlocking);
    expect(
      blocking.map((u) => `${u.file}:${u.name}`),
      'report uploads must carry continue-on-error: true',
    ).toEqual([]);
  });

  it('never tolerates a failed upload of a deliverable', () => {
    // The direction that matters: `dist` going non-blocking would let a broken
    // build report success while every downstream a11y job finds nothing.
    const tolerated = uploads.filter((u) => isDeliverable(u.name) && u.nonBlocking);
    expect(
      tolerated.map((u) => `${u.file}:${u.name}`),
      'deliverable uploads must stay blocking',
    ).toEqual([]);
  });

  it('keeps native unit shard inputs blocking and consumed by the aggregate', () => {
    const shard = uploads.find(
      (u) => u.file === 'ci.yml' && u.name === 'unit-test-shard-${{ matrix.shard }}',
    );
    expect(shard).toBeDefined();
    expect(shard!.nonBlocking).toBe(false);
    const workflow = readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8');
    expect(workflow).toContain('needs: [unit-test-shards]');
    expect(workflow).toContain('pattern: unit-test-shard-*');
    expect(workflow).toContain('verify-inputs .unit-test-reports 4');
    expect(workflow).toContain('--merge-reports=.unit-test-reports/blobs');
  });

  it('makes each a11y browser build its own blocking local dist, with no downloaded fallback', () => {
    expect(() => assertIndependentA11yBuilds(readA11y())).not.toThrow();
    // The generic rule above still protects every existing deliverable.
    expect(uploads.find((u) => u.file === 'a11y.yml' && u.name === 'dist')).toBeUndefined();
  });

  it.each([
    'download',
    'missing-build',
    'tolerated-build',
    'skipped-build',
    'no-local-guard',
  ] as const)('rejects %s even if the other local jobs remain correct', (mutation) => {
    for (const job of lighthouseShards) {
      const workflow = readA11y();
      const steps = workflow.jobs[job].steps;
      const build = steps.findIndex((s) => s.name === 'Build against the local database');
      if (mutation === 'download') steps.splice(build, 0, { uses: 'actions/download-artifact@v8' });
      if (mutation === 'missing-build') steps.splice(build, 1);
      if (mutation === 'tolerated-build') steps[build]['continue-on-error'] = true;
      if (mutation === 'skipped-build') steps[build].if = 'false';
      if (mutation === 'no-local-guard') steps[build].run = 'npm run build';
      expect(() => assertIndependentA11yBuilds(workflow)).toThrow();
    }
  });
});
