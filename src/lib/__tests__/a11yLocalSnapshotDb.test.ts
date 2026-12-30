import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// The a11y workflow's two browser jobs used to point a local build of the PR at
// the PRODUCTION database: about 455,000 API requests a day on 2026-12-12. They
// now load the nightly snapshot into a local Supabase first, the way e2e-pr.yml
// does. These checks keep that wiring from quietly falling back to production.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  id?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
};
type Job = { env?: Record<string, string>; steps: Step[] };

const a11y = parse(read('.github/workflows/a11y.yml')) as { jobs: Record<string, Job> };
const e2ePr = parse(read('.github/workflows/e2e-pr.yml')) as { jobs: Record<string, Job> };
const action = parse(read('.github/actions/local-snapshot-db/action.yml')) as {
  runs: { steps: Step[] };
};
const script = read('scripts/ci/prepare-local-db.sh');

const BROWSER_JOBS = ['axe-playwright', 'axe-route-sweep'];

describe('a11y browser jobs run against the local snapshot database', () => {
  it.each(BROWSER_JOBS)('%s prepares the local database before serving', (job) => {
    const steps = a11y.jobs[job].steps;
    const at = (pred: (s: Step) => boolean) => steps.findIndex(pred);
    const db = at((s) => s.uses === './.github/actions/local-snapshot-db');
    const build = at((s) => s.name === 'Build against the local database');
    const serve = at((s) => s.name === 'Serve dist on :4173');
    expect(db).toBeGreaterThan(-1);
    expect(steps[db].id).toBe('localdb');
    expect(steps[db].with?.['snapshot-key']).toBe('${{ secrets.DB_SNAPSHOT_KEY }}');
    // Only the live-site runs (schedule, or a manual run with a base URL) skip it.
    expect(steps[db].if).toContain("github.event_name != 'schedule'");
    expect(steps[db].if).toContain('!inputs.base_url');
    expect(build).toBeGreaterThan(db);
    expect(steps[build].if).toBe("steps.localdb.outputs.mode == 'local'");
    expect(steps[build].run).toBe('npm run build');
    expect(serve).toBeGreaterThan(build);
    expect(steps[serve].if).toContain("steps.localdb.outputs.mode == 'local'");
  });

  it.each(BROWSER_JOBS)('%s only downloads the production-backed build when not local', (job) => {
    const download = a11y.jobs[job].steps.find((s) => s.name === 'Download dist');
    expect(download?.if).toContain("steps.localdb.outputs.mode != 'local'");
  });

  it('uses the production admin login only when the scan is not local', () => {
    const job = a11y.jobs['axe-playwright'];
    expect(job.env?.E2E_ADMIN_EMAIL).toBeUndefined();
    expect(job.env?.E2E_ADMIN_PASSWORD).toBeUndefined();
    expect(job.env?.PROD_ADMIN_EMAIL).toBe('${{ secrets.E2E_ADMIN_EMAIL }}');
    const run = job.steps.find((s) => s.name === 'Run the a11y specs');
    expect(run?.env?.MODE).toBe('${{ steps.localdb.outputs.mode }}');
    expect(run?.run).toMatch(
      /if \[ "\$MODE" != local \]; then\n\s+export E2E_ADMIN_EMAIL="\$PROD_ADMIN_EMAIL" E2E_ADMIN_PASSWORD="\$PROD_ADMIN_PASSWORD"\n\s*fi/,
    );
    expect(run?.run).toContain('npx playwright test e2e/a11y-admin.spec.ts');
  });
});

describe('one preparation script for both workflows', () => {
  it('e2e-pr and the composite action both run scripts/ci/prepare-local-db.sh', () => {
    const prepare = e2ePr.jobs.specs.steps.find((s) => s.name === 'Prepare the database');
    expect(prepare?.run).toBe('scripts/ci/prepare-local-db.sh');
    const actionPrepare = action.runs.steps.find((s) => s.name === 'Prepare the database');
    expect(actionPrepare?.run).toBe('scripts/ci/prepare-local-db.sh');
    for (const key of ['KEY', 'PROD_DB_URL', 'HIT', 'REBUILD']) {
      expect(prepare?.env?.[key]).toBeDefined();
      expect(actionPrepare?.env?.[key]).toBeDefined();
    }
  });

  it.each(['specs', 'taxonomy'])('%s requires local endpoints in parallel mode', (job) => {
    const steps = e2ePr.jobs[job].steps;
    const prepare = steps.find((s) => s.id === 'db');
    expect(prepare?.run).toBe('scripts/ci/prepare-local-db.sh');
    expect(prepare?.env?.KEY).toBe('${{ secrets.DB_SNAPSHOT_KEY }}');
    expect(prepare?.env?.HIT).toContain('steps.snap_exact.outputs.cache-matched-key');
    if (job === 'taxonomy') {
      expect(prepare?.env?.PROD_DB_URL).toBeUndefined();
      expect(prepare?.env?.REBUILD).toBe('false');
    } else {
      expect(prepare?.env?.PROD_DB_URL).toContain("needs.plan.outputs.mode == 'legacy'");
    }
    const guard = steps.find(
      (s) => s.name === 'Refuse shared or production backend for parallel suites',
    );
    expect(guard?.if).toBe("needs.plan.outputs.mode == 'parallel'");
    expect(guard?.run).toContain('test "$MODE" = local');
    expect(guard?.run).toContain('VITE_SUPABASE_URL');
    expect(guard?.run).toContain('E2E_TAXONOMY_DB_URL');
  });

  it('the script reports its mode and exports the local login and API', () => {
    expect(script).toMatch(/^#!\/usr\/bin\/env bash\n/);
    expect(script).toContain('set -eo pipefail');
    expect(script).toContain('echo "mode=prod" >> "$GITHUB_OUTPUT"; exit 0');
    expect(script).toContain('echo "mode=local" >> "$GITHUB_OUTPUT"');
    expect(script).toContain('echo "VITE_SUPABASE_URL=$API_URL"');
    expect(script).toContain('echo "E2E_ADMIN_EMAIL=$email"');
  });
});
