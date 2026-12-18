import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// 2026-12-17: content_revision_prune's hourly runs crept 1.7s -> 45s -> three
// errors at exactly 120.0s (the pg_cron statement ceiling), tripping
// auto-pause at consecutive_failures >= 3. The nightly reconciler then
// unscheduled the job, and because this automation is action.type = 'rpc',
// sync_automations_to_cron() cannot put it back — every rpc automation is
// scheduled by its own migration. Meanwhile the one health check that names a
// stopped prune sits behind an HTTP branch that only warned.
const ROOT = process.cwd();
const MIGRATION = '99991797586197_content_revision_prune_batch_fits_cron_ceiling.sql';

// The migration's header quotes the old batch, the old verb and the phrase
// "auto-paused then recovered" verbatim in order to explain them, so every
// assertion here runs over comment-stripped source. An unstripped toContain
// passes against a file whose statements have been deleted.
const strip = (sql: string) =>
  sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');
const sql = strip(readFileSync(join(ROOT, 'supabase/migrations', MIGRATION), 'utf8'));
const statements = sql.slice(0, sql.indexOf('DO $verify$'));
const verify = sql.slice(sql.indexOf('DO $verify$'));

const script = readFileSync(join(ROOT, 'scripts/check-pipeline-health.mjs'), 'utf8');

describe('content_revision_prune is re-armed at a batch that fits the cron ceiling', () => {
  it('schedules the job rather than altering it — the job row no longer exists', () => {
    expect(statements).toMatch(/cron\.schedule\(/);
    // alter_job requires the job to exist; after the reconciler unscheduled it
    // that call silently updates nothing (its job_id subselect is NULL).
    expect(statements).not.toMatch(/cron\.alter_job/);
  });

  it('cuts the batch to one that fits 120s at the measured 6.4ms/row', () => {
    const batches = [...statements.matchAll(/run_content_revision_prune\((\d+),\s*21\)/g)].map((m) =>
      Number(m[1]),
    );
    expect(batches.length).toBeGreaterThanOrEqual(2); // registry command + cron command
    for (const b of batches) {
      // 6.4 ms/row was measured on prod (10,000 rows -> 64.0s). Anything that
      // needs more than ~60s of the 120s ceiling has no headroom for a loaded
      // instance, which is exactly how 45s became a timeout.
      expect(b * 0.0064).toBeLessThan(60);
      // ...and hourly capacity must still outpace the ~40.7k/day written.
      expect(b * 24).toBeGreaterThan(40_700);
    }
    expect(new Set(batches).size).toBe(1); // registry and cron may not disagree
  });

  it('clears enabled and consecutive_failures together', () => {
    expect(statements).toMatch(/enabled\s*=\s*true/);
    expect(statements).toMatch(/consecutive_failures\s*=\s*0/);
  });

  it('asserts the live cron exists, not just that the registry was re-enabled', () => {
    // An rpc row re-enabled with no cron job is on-but-unscheduled: it reads
    // healthy in the registry and runs never. That is the state this file exists
    // to leave behind, so the postcondition has to read cron.job itself.
    expect(verify).toMatch(/FROM cron\.job WHERE jobname = 'content_revision_prune'/);
    expect(verify).toMatch(/P2 failed: registry re-enabled but no live cron job exists/);
    // Every postcondition must RAISE, not merely be present.
    expect((verify.match(/RAISE EXCEPTION/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(verify).not.toMatch(/\bfalse\b/);
  });

  it('skips rather than raises when there is no registry row', () => {
    // The CI database is a schema-only snapshot plus a replay of newer
    // migrations, so admin_automations is EMPTY there. A hard precondition on
    // a missing row aborts the whole replay rather than this one file — which
    // is how this migration first failed `Critical paths`. Soft on the
    // precondition, hard on everything it actually reached.
    expect(statements).toMatch(/IF NOT EXISTS \(SELECT 1 FROM public\.admin_automations/);
    const guard = statements.slice(statements.indexOf('IF NOT EXISTS'));
    const branch = guard.slice(0, guard.indexOf('END IF;'));
    expect(branch).toMatch(/RAISE NOTICE/);
    expect(branch).toMatch(/RETURN;/);
    expect(branch).not.toMatch(/RAISE EXCEPTION/);
    // The verify block has to be soft in the same case, or it re-raises what
    // the re-arm just skipped.
    expect(verify).toMatch(/IF v_reg IS NULL THEN\s*\n\s*RAISE NOTICE/);
    // ...and the cron must be scheduled INSIDE the guard: a job for an
    // automation with no registry row is an unregistered live job.
    expect(branch.length + guard.indexOf('END IF;')).toBeGreaterThan(0);
    expect(statements.indexOf('cron.schedule')).toBeGreaterThan(statements.indexOf('IF NOT EXISTS'));
  });

  it('leaves the retention rule itself alone', () => {
    // Only the batch moves. The horizon, the system-actor scope and the
    // function body are not this file's business.
    expect(statements).not.toMatch(/CREATE OR REPLACE FUNCTION/i);
    expect(statements).not.toMatch(/DELETE FROM public\.content_revisions/i);
    // And it must not assert on the body via pg_get_functiondef either: that
    // call returns the body WITH comments, so a presence check there is
    // satisfied by the prose explaining the predicate. The retention rule is
    // asserted over comment-stripped source in contentRevisionRetention.test.ts.
    expect(sql).not.toMatch(/pg_get_functiondef/);
  });
});

describe('a content_revision_signals probe that cannot run fails instead of warning', () => {
  // The end anchor is code, not prose: the explanatory comment added above the
  // HTTP branch names prune_cron_scheduled, so slicing to the bare key ends the
  // section BEFORE the branch being asserted and every check below goes vacuous.
  // It failed that way on correct code first.
  const section = script.slice(
    script.indexOf('rpc/content_revision_signals'),
    script.indexOf('cr.prune_cron_scheduled === false'),
  );

  it('found the section it is asserting on', () => {
    // Positive control: a slice that silently came back empty would make every
    // assertion below vacuous.
    expect(section.length).toBeGreaterThan(200);
  });

  it('warns only on 404 — the undeployed window — and fails on anything else', () => {
    expect(section).toMatch(/res\.status === 404/);
    // The else-branch has to be bounded at its own closing brace. Slicing to the
    // end of `section` instead reaches forward over the orphaned-trigger,
    // pg-disabled and generated-column checks, which each carry their own
    // `FAILED = true` — so the assertion matched one of those and SURVIVED a
    // mutation that deleted the line it exists to pin.
    const notFound = section.slice(section.indexOf('res.status === 404'));
    const open = notFound.indexOf('} else {');
    const close = notFound.indexOf('\n    }\n  } else {');
    expect(close).toBeGreaterThan(open);
    const elseBranch = notFound.slice(open, close);
    expect(elseBranch).toMatch(/FAILED = true/);
    expect(elseBranch).toMatch(/the gauge could not run/);
  });

  it('still hard-fails when the prune cron is gone while the trail is live', () => {
    // The check that would have named the 2026-12-17 outage. It is downstream
    // of the HTTP branch above, which is why that branch had to stop warning.
    const prune = script.slice(script.indexOf('prune_cron_scheduled === false'));
    expect(prune.slice(0, 600)).toMatch(/FAILED = true/);
  });
});
