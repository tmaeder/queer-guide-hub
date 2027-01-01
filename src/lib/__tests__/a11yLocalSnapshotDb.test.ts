import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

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
type Job = {
  name?: string;
  needs?: string[];
  outputs?: Record<string, string>;
  if?: string;
  env?: Record<string, string>;
  steps: Step[];
  strategy?: { matrix?: { route?: string[] } };
};
const a11y = parse(read('.github/workflows/a11y.yml')) as {
  jobs: Record<string, Job>;
};
const e2ePr = parse(read('.github/workflows/e2e-pr.yml')) as {
  jobs: Record<string, Job>;
};
const action = parse(read('.github/actions/local-snapshot-db/action.yml')) as {
  inputs: Record<string, unknown>;
  outputs?: Record<string, { value?: string }>;
  runs: { steps: Step[] };
};
const script = read('scripts/ci/prepare-local-db.sh');
const LIGHTHOUSE_SHARDS = ['lighthouse-a', 'lighthouse-b', 'lighthouse-c'];
const BROWSER_JOBS = ['axe-playwright', 'axe-route-sweep', ...LIGHTHOUSE_SHARDS];

describe('isolated a11y browser jobs', () => {
  it.each(BROWSER_JOBS)(
    '%s prepares a local database before build and preview, never falls back',
    (job) => {
      const steps = a11y.jobs[job].steps;
      const db = steps.findIndex((s) => s.uses === './.github/actions/local-snapshot-db');
      const build = steps.findIndex((s) => s.name === 'Build against the local database');
      const serve = steps.findIndex((s) => s.name === 'Serve dist on :4173');
      expect(db).toBeGreaterThan(-1);
      expect(steps[db].id).toBe('localdb');
      expect(steps[db].with?.['snapshot-key']).toBe('${{ secrets.DB_SNAPSHOT_KEY }}');
      expect(steps[db].if ?? '').not.toMatch(/schedule|live|base_url/);
      expect(build).toBeGreaterThan(db);
      expect(steps[build].if).toBe(steps[db].if);
      expect(steps[build].run).toContain('test "${{ steps.localdb.outputs.mode }}" = local');
      expect(steps[build].run).toContain('node scripts/ci/local-test-backend.mjs test');
      expect(steps[build].run).toContain('node scripts/ci/local-realtime-ready.mjs');
      const install = steps.findIndex((step) => step.run === 'npm ci');
      expect(install).toBeGreaterThan(-1);
      expect(install).toBeLessThan(db);
      expect(steps[build].run).toContain('npm run build');
      expect(serve).toBeGreaterThan(build);
      expect(steps[serve].if).toBe(steps[db].if);
      expect(steps[serve].run).toContain('--host 127.0.0.1');
      expect(steps.some((s) => s.name === 'Download dist')).toBe(false);
    },
  );

  it('keeps all 13 original Lighthouse routes, direct travel and the >=95 score guard', () => {
    expect(a11y.jobs.lighthouse.strategy?.matrix?.route).toEqual([
      '/',
      '/events',
      '/venues',
      '/places',
      '/travel',
      '/news',
      '/marketplace',
      '/trips/discover',
      '/submit',
      '/cities',
      '/hotels',
      '/personalities',
      '/help',
      '/pride',
    ]);
    const reporter = a11y.jobs.lighthouse;
    expect(reporter.name).toBe('Lighthouse a11y >= 95');
    expect(reporter.needs).toEqual(['changes', 'build', ...LIGHTHOUSE_SHARDS]);
    expect(reporter.if).toContain('always()');
    expect(reporter.env?.ROUTE).toBe('${{ matrix.route }}');
    expect(reporter.steps.some((s) => s.name === 'Build against the local database')).toBe(false);
    expect(
      reporter.steps.find((s) => s.name === 'Verify individual Lighthouse route result')?.run,
    ).toContain('node scripts/ci/lighthouse-local-shards.mjs report "$ROUTE"');
    expect(a11y.jobs.build.outputs?.snapshot).toBe('${{ steps.localdb.outputs.snapshot }}');
    expect(action.outputs?.snapshot?.value).toBe('${{ steps.snap.outputs.cache-matched-key }}');
    for (const job of LIGHTHOUSE_SHARDS) {
      const shard = a11y.jobs[job];
      const ready = shard.steps.find((s) => s.name === 'Require exact planned snapshot identity');
      expect(ready?.run).toBe('test -n "$SNAPSHOT"');
      expect(ready?.env?.SNAPSHOT).toBe('${{ needs.build.outputs.snapshot }}');
      const db = shard.steps.find((s) => s.id === 'localdb');
      expect(db?.with?.['cache-key']).toBe('${{ needs.build.outputs.snapshot }}');
      const run = shard.steps.find((s) => s.name === 'Lighthouse a11y');
      expect(run?.env?.BASE_URL).toBe('http://127.0.0.1:4173');
      expect(run?.run).toContain('node scripts/ci/local-test-backend.mjs browser');
      expect(run?.run).toContain('node --test scripts/ci/lighthouse-local-shards.test.mjs');
      expect(run?.run).toContain('node scripts/ci/lighthouse-local-shards.mjs scan ' + job.at(-1));
      expect(shard.outputs?.manifest).toBe('${{ steps.scan.outputs.manifest }}');
    }
    expect(read('scripts/ci/lighthouse-local-shards.mjs')).toContain('if (score < 95)');
  });

  it('rejects remote manual URLs and keeps all a11y test modes local, with exact skip audit', () => {
    const detect = a11y.jobs.changes.steps.find((s) => s.id === 'detect');
    expect(detect?.run).toContain('"$MANUAL_BASE_URL" != "http://127.0.0.1:4173"');
    expect(detect?.run).toContain('"$MANUAL_BASE_URL" != "http://localhost:4173"');
    expect(detect?.run).toContain('exit 1');
    const job = a11y.jobs['axe-playwright'];
    expect(job.env?.E2E_BASE_URL).toBe('http://127.0.0.1:4173');
    expect(read('.github/workflows/a11y.yml')).not.toMatch(
      /secrets\.E2E_ADMIN_|PROD_ADMIN|https:\/\/queer\.guide|outputs\.live/,
    );
    const local = job.steps.find((s) => s.name === 'Run local a11y specs');
    expect(local?.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe('a11y-report.json');
    expect(local?.run).toContain('node scripts/ci/local-test-backend.mjs browser');
    const specs =
      'e2e/auth.setup.ts e2e/a11y-admin.spec.ts e2e/a11y-events.spec.ts e2e/a11y-header.spec.ts e2e/a11y-dialogs.spec.ts e2e/focus-visible.spec.ts --workers=1';
    expect(local?.run).toContain(specs);
    expect(local?.run?.split('\n')).toContain(
      'node scripts/ci/check-a11y-local-report.mjs a11y-report.json',
    );
    expect(local?.run).toContain('test "$a11y_status" -eq 0');
  });
});

describe('one fail-closed local preparation action', () => {
  it('e2e-pr and a11y use the same local-only composite without production credentials', () => {
    const prepare = e2ePr.jobs.specs.steps.find((s) => s.name === 'Prepare the database');
    expect(prepare?.uses).toBe('./.github/actions/local-snapshot-db');
    expect(prepare?.with?.['snapshot-key']).toBe('${{ secrets.DB_SNAPSHOT_KEY }}');
    expect(prepare?.with?.['snapshot-changed']).toBe('${{ needs.plan.outputs.snapshot_changed }}');
    expect(Object.keys(action.inputs).sort()).toEqual([
      'cache-key',
      'snapshot-changed',
      'snapshot-key',
    ]);
    const actionPrepare = action.runs.steps.find((s) => s.name === 'Prepare the database');
    expect(actionPrepare?.run).toContain('scripts/ci/prepare-local-db.sh');
    expect(actionPrepare?.run).toContain('node --test scripts/ci/local-cron-container.test.mjs');
    expect(Object.keys(actionPrepare?.env ?? {}).sort()).toEqual([
      'HIT',
      'KEY',
      'SNAPSHOT_CHANGED',
    ]);
    expect(read('.github/workflows/e2e-pr.yml')).not.toMatch(
      /PROD_DB_URL|PROD_ADMIN_EMAIL|PROD_ADMIN_PASSWORD|secrets\.SUPABASE_DB_URL/,
    );
    const tests = e2ePr.jobs.specs.steps.find((s) => s.name === 'Run critical-path specs');
    expect(tests?.run).toContain('node scripts/ci/local-test-backend.mjs browser');
    expect(tests?.run?.split('\n')).toContain(
      'node scripts/ci/check-critical-skips.mjs critical-reports/critical-paths.json',
    );
    expect(tests?.run).not.toContain('$MODE');
  });

  it.each(['specs', 'taxonomy'])(
    '%s restores the planned snapshot before browser tests',
    (name) => {
      const steps = e2ePr.jobs[name].steps;
      const prepare = steps.find((s) => s.id === 'db');
      expect(prepare?.uses).toBe('./.github/actions/local-snapshot-db');
      expect(prepare?.with?.['cache-key']).toBe('${{ needs.plan.outputs.snapshot }}');
      expect(prepare?.with?.['snapshot-key']).toBe('${{ secrets.DB_SNAPSHOT_KEY }}');
      expect(prepare?.with?.['snapshot-changed']).toBe(
        '${{ needs.plan.outputs.snapshot_changed }}',
      );
      expect(steps.find((s) => s.name === 'Build app')?.run).toContain(
        'node scripts/ci/local-realtime-ready.mjs',
      );
      expect(steps.some((s) => s.run?.includes('node scripts/ci/check-critical-report.mjs'))).toBe(
        true,
      );
    },
  );

  it('gives the local admin a profile before the directory seed resolves reviews as them', () => {
    const script = readFileSync('scripts/ci/prepare-local-db.sh', 'utf8');
    const profile = script.indexOf('insert into public.profiles (user_id)');
    expect(profile).toBeGreaterThan(-1);
    expect(script.indexOf('/tmp/ci-directory-fixtures.sql')).toBeGreaterThan(profile);
  });

  it('starts genuine local realtime, restores only the existing policy and requires actual SDK readiness', () => {
    const start = script.split('\n').find((line) => line.includes('supabase-retry.sh start'));
    expect(start).toBeDefined();
    expect(start?.split(' -x ')[1]?.split(',')).not.toContain('realtime');
    expect(script).toContain('/realtime/v1/api/ping');
    const restore = script.indexOf('node scripts/ci/local-cron-container.mjs inbox-policy');
    expect(restore).toBeGreaterThan(script.indexOf('Local cron isolation changed during replay'));
    expect(restore).toBeLessThan(script.indexOf('/auth/v1/admin/users'));
    const policy = read('scripts/ci/restore-local-inbox-realtime-policy.sql');
    expect(policy).toContain('create policy "inbox topic: owner receives"');
    expect(policy).toContain("realtime.topic() = 'inbox:' || (select auth.uid())::text");
    expect(policy).not.toMatch(/\bgrant\s+(?:select|all|usage)\b/i);
    const critical = Object.values(e2ePr.jobs).find((job) =>
      job.steps.some((step) => step.name === 'Build app'),
    );
    expect(critical).toBeDefined();
    const npm = critical!.steps.findIndex((step) => step.run === 'npm ci');
    const build = critical!.steps.findIndex((step) => step.name === 'Build app');
    expect(npm).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(npm);
    const run = critical!.steps[build].run ?? '';
    expect(run.indexOf('node scripts/ci/local-realtime-ready.mjs')).toBeGreaterThan(-1);
    expect(run.indexOf('npm run build')).toBeGreaterThan(
      run.indexOf('node scripts/ci/local-realtime-ready.mjs'),
    );
    const inbox = read('e2e/messages.spec.ts');
    expect(inbox).not.toContain('test.skip(LOCAL_BACKEND');
    expect(inbox).toContain('replies.length, { timeout: 20_000 }).toBeGreaterThan(0)');
    expect(inbox).toContain('r.includes(\'"status":"ok"\')');
  });

  it('requires cache and validated local status before any DB or API mutation; no dump or eval', () => {
    expect(script).toMatch(/^#!\/usr\/bin\/env bash\n/);
    expect(script).toContain('set -euo pipefail');
    expect(script).toContain('node scripts/ci/local-test-backend.mjs snapshot');
    expect(script).not.toContain('mode=prod');
    expect(script).not.toContain('db-snapshot.sh dump');
    expect(script).not.toContain('PROD_DB_URL');
    expect(script).not.toContain('eval "$(supabase status');
    const validated = script.indexOf('node scripts/ci/local-test-backend.mjs status');
    expect(validated).toBeGreaterThan(-1);
    expect(script.indexOf('db-snapshot.sh load')).toBeGreaterThan(validated);
    const before = script.indexOf('node scripts/ci/local-cron-container.mjs before-start');
    expect(before).toBeGreaterThan(-1);
    expect(script.indexOf('supabase-retry.sh start')).toBeGreaterThan(before);
    const launcher = script.indexOf('node scripts/ci/local-cron-container.mjs disable');
    expect(launcher).toBeGreaterThan(validated);
    expect(script.indexOf('db-snapshot.sh load')).toBeGreaterThan(launcher);
    expect(script).toContain('cron_isolated ||');
    expect(script).toContain('node scripts/ci/local-cron-container.mjs verify');
    expect(script).not.toContain(
      'psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select current_setting',
    );
    expect(read('scripts/ci/disable-local-cron-launcher.sql')).toContain(
      "alter system set cron.launch_active_jobs='off'",
    );

    expect(script.indexOf('/auth/v1/admin/users')).toBeGreaterThan(validated);
    expect(script).toContain('echo "mode=local" >> "$GITHUB_OUTPUT"');
    expect(script).toContain('echo "VITE_SUPABASE_URL=$API_URL"');
    expect(script).toContain('echo "E2E_ADMIN_EMAIL=$email"');
  });
});
