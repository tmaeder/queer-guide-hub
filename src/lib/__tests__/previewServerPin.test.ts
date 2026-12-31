import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/**
 * The a11y workflow serves `dist` on :4173. It once fetched its static server
 * from the npm registry at job runtime (`npx -y serve@14`) inside a 30-second
 * readiness budget with no retry, so a slow registry failed the job before a
 * single test ran.
 *
 * The server is now `vite preview` (the same one e2e-pr.yml uses). It replaced
 * the `serve` devDependency, whose serve-handler pins a vulnerable minimatch 3
 * with no patched release. Every local browser job now builds against its own
 * isolated backend. Each installs the exact lockfile with npm ci and serves
 * that build using ./node_modules/.bin/vite: no npx or global Vite fallback,
 * including the 13-route Lighthouse matrix.
 */

const ROOT = process.cwd();
const WORKFLOW = join(ROOT, '.github', 'workflows', 'a11y.yml');

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
const workflow = readFileSync(WORKFLOW, 'utf8');

/**
 * Comment lines stripped. The workflow documents the old `npx -y serve@14`
 * and the `serve` devDependency in comments explaining why they were removed;
 * assertions about what the workflow RUNS must read only what it runs.
 */
const commands = workflow
  .split('\n')
  .filter((l) => !/^\s*#/.test(l))
  .join('\n');

type Step = {
  uses?: string;
  name?: string;
  run?: string;
  if?: string;
  'continue-on-error'?: boolean | string;
};
type Job = { steps: Step[] };
type Workflow = { jobs: Record<string, Job> };
const lighthouseJobs = ['lighthouse-a', 'lighthouse-b', 'lighthouse-c'];
const browserJobs = ['axe-playwright', 'axe-route-sweep', ...lighthouseJobs];
const localBuildJobs = ['build', ...browserJobs];
const readWorkflow = () => parse(workflow) as Workflow;

function assertPinnedLocalPreview(parsed: Workflow) {
  for (const jobName of localBuildJobs) {
    const job = parsed.jobs[jobName];
    if (!job) throw new Error(`${jobName}: local build job missing`);
    const { steps } = job;
    const checkout = steps.findIndex((s) => /^actions\/checkout@/.test(s.uses ?? ''));
    const setupNode = steps.findIndex((s) => /^actions\/setup-node@/.test(s.uses ?? ''));
    const install = steps.findIndex((s) => s.run?.trim() === 'npm ci');
    const localdb = steps.findIndex((s) => s.uses === './.github/actions/local-snapshot-db');
    const build = steps.findIndex((s) =>
      s.run?.split('\n').some((line) => line.trim() === 'npm run build'),
    );
    if (!(
      checkout >= 0 &&
      checkout < setupNode &&
      setupNode < install &&
      install < localdb &&
      localdb < build
    )) {
      throw new Error(
        `${jobName}: checkout, pinned npm ci, local snapshot and build must run in order`,
      );
    }
    const applicable =
      jobName === 'axe-playwright' ? "needs.changes.outputs.relevant == 'true'" : undefined;
    if (
      steps[install].if !== applicable ||
      (steps[install]['continue-on-error'] !== undefined &&
        steps[install]['continue-on-error'] !== false)
    ) {
      throw new Error(`${jobName}: npm ci must remain mandatory`);
    }
    if (
      steps.some((s) =>
        /(^|\n)\s*npm\s+(?:install|i)\b(?![^\n]*\s(?:-g|--global)(?:\s|$))/.test(s.run ?? ''),
      )
    ) {
      throw new Error(`${jobName}: mutable dependency install`);
    }
    if (!browserJobs.includes(jobName)) continue;
    const serve = steps.findIndex((s) => s.name === 'Serve dist on :4173');
    if (
      serve <= build ||
      !steps[serve].run
        ?.split('\n')
        .some((line) =>
          /^\s*\.\/node_modules\/\.bin\/vite\s+preview\s+--host\s+127\.0\.0\.1\s+--port\s+4173\s+--strictPort\s*>\s*serve\.log\s+2>&1\s*&\s*$/.test(
            line,
          ),
        )
    ) {
      throw new Error(`${jobName}: serve the current local dist from pinned Vite on loopback`);
    }
  }
  const allCommands = Object.values(parsed.jobs)
    .flatMap((job) => job.steps.map((step) => step.run ?? '').join('\n'))
    .join('\n');
  // Global Lighthouse itself remains as before; only Vite/serve are forbidden.
  if (
    allCommands
      .split('\n')
      .some(
        (line) =>
          /\bnpm\b/.test(line) &&
          /(?:^|\s)(?:-g|--global)(?:\s|$)/.test(line) &&
          /(?:^|\s)(?:vite|serve)(?:@|\s|$)/.test(line),
      )
  ) {
    throw new Error('Global Vite/serve install is forbidden');
  }
}

describe('the a11y preview server is pinned, not fetched at job runtime', () => {
  const locked: string | undefined = lock.packages?.['node_modules/vite']?.version;

  it('vite is a devDependency with an exact version in the lockfile', () => {
    expect(pkg.devDependencies?.vite, 'vite must be in devDependencies').toBeDefined();
    expect(locked).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('serve is gone: no devDependency and no command runs it', () => {
    expect(pkg.devDependencies?.serve).toBeUndefined();
    expect(commands).not.toMatch(/\bserve\s+-s\s+dist/);
    expect(commands).not.toMatch(/\bserve@/);
  });

  it('is never fetched with npx -y, which is what made the job flaky', () => {
    expect(commands).not.toMatch(/npx\s+-y\s+(serve|vite)/);
  });

  it('uses pinned npm ci and loopback node_modules Vite in every local build/browser job', () => {
    expect(() => assertPinnedLocalPreview(readWorkflow())).not.toThrow();
  });

  it('never installs a global Vite or serve binary', () => {
    expect(commands).not.toMatch(
      /npm\s+(?:i|install)\s+(?:-g|--global)[^\n]*\b(?:vite|serve)(?:@|\s|$)/,
    );
    expect(commands).not.toMatch(/\bnpx\s+(?:-y\s+)?(?:vite|serve)(?:@|\s|$)/);
    expect(commands).not.toMatch(/\bnpm\s+exec\s+(?:--\s+)?(?:vite|serve)(?:@|\s|$)/);
  });

  describe.each(lighthouseJobs)('%s', (job) => {
    it.each([
      'mutable-install',
      'global-vite',
      'npx-preview',
      'remote-listener',
      'serve-before-build',
    ] as const)('rejects %s in one runner', (mutation) => {
      const parsed = readWorkflow();
      const steps = parsed.jobs[job].steps;
      const install = steps.findIndex((s) => s.run?.trim() === 'npm ci');
      const serve = steps.findIndex((s) => s.name === 'Serve dist on :4173');
      const build = steps.findIndex((s) => s.name === 'Build against the local database');
      if (mutation === 'mutable-install') steps[install].run = 'npm install';
      if (mutation === 'global-vite') steps.push({ run: `npm i -g vite@${locked}` });
      if (mutation === 'npx-preview')
        steps[serve].run = steps[serve].run?.replace('./node_modules/.bin/vite', 'npx vite');
      if (mutation === 'remote-listener')
        steps[serve].run = steps[serve].run?.replace('--host 127.0.0.1', '--host 0.0.0.0');
      if (mutation === 'serve-before-build')
        [steps[serve], steps[build]] = [steps[build], steps[serve]];
      expect(() => assertPinnedLocalPreview(parsed)).toThrow();
    });
  });
});
