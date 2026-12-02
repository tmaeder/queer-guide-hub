import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the wiring of `pipeline-geocode` into the recurring engine.
 *
 * WHY A TEXT GUARD AT ALL. The migration's own `do $verify$` block asserts the
 * reached state on prod and is the stronger check — but it binds only the
 * migration that carries it. Nothing stops a later `CREATE OR REPLACE` or a
 * hand edit from dropping the run-tracking wrapper, the auth header or the
 * ordering, and the defect this whole change fixes was precisely a built stage
 * that no cron invoked. A missing cron is invisible; a failing test is not.
 *
 * Asserted over COMMENT-STRIPPED source throughout: this migration's header
 * quotes the very strings several assertions look for (`pipeline-geocode`,
 * `W_NO_COUNTRY`, `internal_invoke_secret`), so an unstripped search would be
 * satisfied by the prose while the statement was gone.
 */

const MIGRATION = '99991796066113_wire_staging_geocode_stage.sql';
const MIGRATIONS_DIR = join(process.cwd(), 'supabase/migrations');
const FUNCTIONS_DIR = join(process.cwd(), 'supabase/functions');

/** Drop whole-line SQL comments. Mid-line `--` is left alone deliberately. */
function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

function stripTsComments(ts: string): string {
  return ts
    .split('\n')
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*');
    })
    .join('\n');
}

const raw = readFileSync(join(MIGRATIONS_DIR, MIGRATION), 'utf8');
const sql = stripSqlComments(raw);

describe('the migration exists under its allocated version', () => {
  it('is present in the migrations directory', () => {
    // A renumber must move the file AND this constant together; the version is
    // what `db push` matches on.
    expect(readdirSync(MIGRATIONS_DIR)).toContain(MIGRATION);
  });

  it('carries a transaction and its own postconditions', () => {
    expect(sql).toMatch(/^\s*begin;/m);
    expect(sql).toMatch(/commit;\s*$/);
    expect(sql).toContain('do $verify$');
  });
});

describe('the registry row is complete and canonical', () => {
  it('supplies every NOT NULL column', () => {
    // `name`, `trigger` and `managed_by` are all NOT NULL and `trigger` has no
    // default — the first dry run failed on `name` precisely because an earlier
    // draft listed only the columns it expected to need.
    const insert = sql.slice(sql.indexOf('insert into public.admin_automations'));
    for (const col of [
      'slug',
      'name',
      'managed_by',
      'trigger',
      'action',
      'schedule',
      'enabled',
      'conditions',
    ]) {
      expect(insert).toContain(col);
    }
    expect(insert).toContain(`'{"type":"schedule"}'::jsonb`);
    expect(insert).toContain(`'system'`);
  });

  it('stores the RAW post, not the wrapped form', () => {
    // The registry is canonical: `admin_automation_effective_command()` derives
    // the run-tracked form. Storing the wrapped form here means the next
    // reconciler pass re-wraps an already-wrapped command.
    const insert = sql.slice(
      sql.indexOf('insert into public.admin_automations'),
      sql.indexOf('on conflict'),
    );
    expect(insert).toContain('net.http_post');
    expect(insert).not.toContain('admin_automation_run_begin');
    expect(insert).not.toContain('automation_http_post');
  });

  it('carries BOTH credentials the sibling drains use', () => {
    // `requireInternalOrAdmin` accepts the internal secret; an anon bearer
    // alone is a 401, which is how a new cron silently does nothing.
    expect(sql).toContain('internal_invoke_secret');
    expect(sql).toContain('legacy_anon_key');
  });

  it('is idempotent on re-apply and re-enables', () => {
    expect(sql).toContain('on conflict (slug) do update');
    expect(sql).toMatch(/enabled\s*=\s*true/);
  });
});

describe('the cron is scheduled with the run-tracked command', () => {
  it('derives the effective command and refuses an empty one', () => {
    expect(sql).toContain('admin_automation_effective_command');
    // An inert job is worse than no job: it reports success and does nothing.
    expect(sql).toMatch(/refusing to schedule an inert job/);
  });

  it('passes both arguments to effective_command', () => {
    // The signature is (p_slug text, p_command text). A one-arg call is a
    // silent PGRST/42883 depending on the caller.
    const block = sql.slice(sql.indexOf('admin_automation_effective_command'));
    expect(block).toMatch(/admin_automation_effective_command\(\s*'staging_geocode',/);
  });

  it('unschedules before scheduling so a re-apply does not duplicate', () => {
    const i = sql.indexOf('cron.unschedule');
    const j = sql.indexOf('cron.schedule');
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
  });
});

describe('postconditions assert the reached state, not the statements', () => {
  const verify = sql.slice(sql.indexOf('do $verify$'));

  it('asserts the cron is run-tracked', () => {
    expect(verify).toContain('admin_automation_run_begin');
    expect(verify).toContain('automation_http_post');
  });

  it('asserts the geocode runs BEFORE every validate drain', () => {
    // Derived from cron.job rather than hardcoded, so a sibling reschedule
    // breaks this instead of silently reordering the pipeline.
    //
    // The underscores are LIKE-escaped in the migration (`'%\_drain\_validate'
    // escape '\'`) because a bare `_` is a single-character wildcard — without
    // the escape the pattern also matches `xdraintvalidate` and friends. Assert
    // the escaped form, and assert the escape clause itself, or this passes
    // against a pattern that silently matches more than it means to.
    expect(verify).toContain(String.raw`%\_drain\_validate`);
    expect(verify).toContain(String.raw`escape '\'`);
    expect(verify).toMatch(/split_part\(schedule, ' ', 1\)::int <= 2/);
  });

  it('asserts the staging arm reports its COHORT SIZE, not just gaps', () => {
    // Zero gaps over an empty queue and a clean queue are the same zero.
    expect(verify).toMatch(/\?\s*'pending'/);
    expect(verify).toMatch(/a zero would be unreadable/);
  });

  it('asserts every pre-existing arm of the sentinel survives the patch', () => {
    for (const arm of ['venues', 'events', 'hotels', 'organizations', 'cities', 'queue']) {
      expect(verify).toContain(`? '${arm}'`);
    }
  });

  it('every postcondition RAISES rather than merely testing', () => {
    // Asserting a condition is present is satisfied by a branch whose raise has
    // been removed. Count the raises instead.
    const raises = verify.match(/raise exception/g) ?? [];
    expect(raises.length).toBeGreaterThanOrEqual(9);
  });
});

describe('the sentinel is patched, never restated', () => {
  it('reads the live definition instead of rebuilding from a file', () => {
    // This body has been redefined by several migrations; the newest repo copy
    // is not necessarily the live one, so a restatement silently reverts
    // whatever landed in between.
    expect(sql).toContain('pg_get_functiondef');
    expect(sql).not.toMatch(/create or replace function public\.geo_address_gap_counts/i);
  });

  it('aborts when its anchor is gone rather than patching blindly', () => {
    expect(sql).toMatch(/anchor % not found/);
  });

  it('is idempotent — a second apply leaves the arm alone', () => {
    expect(sql).toMatch(/already carries a staging arm/);
  });
});

describe('the function this migration wires is the one that fills geo', () => {
  const fn = stripTsComments(
    readFileSync(join(FUNCTIONS_DIR, 'pipeline-geocode/index.ts'), 'utf8'),
  );

  it('keeps Photon properties, not only coordinates', () => {
    // The original wrote lat/lng alone and discarded countrycode/postcode/state
    // from the same response.
    expect(fn).toContain('applyPlace');
    expect(fn).toContain('photonReverse');
    expect(fn).toContain('photonForward');
  });

  it('re-opens validation only where NO human has decided', () => {
    // Re-validating a row a person approved would discard the decision — the
    // 40-day ai_validation_status incident in reverse.
    expect(fn).toMatch(/reviewed_by/);
    expect(fn).toMatch(/ai_validation_status['"]?\]?\s*=\s*['"]pending['"]/);
    expect(fn).toMatch(/is\('reviewed_by', null\)/);
  });

  it('applies the geo fill even on a human-decided row', () => {
    // The reviewed_by predicate must scope the RE-OPEN only. Applying it to the
    // whole UPDATE silently drops the fill on the rows closest to committing.
    expect(fn).toMatch(/if \(reopen\) upd = upd\.is\('reviewed_by', null\)/);
  });

  it('separates a transport failure from a decision about the row', () => {
    // An unreachable geocoder is not evidence about any row; folding the two
    // together is how a dead upstream reads as a clean corpus.
    expect(fn).toContain('transport_failures');
    expect(fn).toContain('photon_unavailable');
  });

  it('returns per-row results, not only tallies', () => {
    // A refusal and a FALSE refusal are indistinguishable in an aggregate.
    expect(fn).toMatch(/results,/);
    expect(fn).toContain('refusals');
  });

  it('paces its Photon calls by the upstream that answered, on both arms', () => {
    const pauses = fn.match(/await photonPause\(\)/g) ?? [];
    expect(pauses.length).toBe(2);
    expect(fn).toContain('flushPhotonMetrics()');
  });
});

describe('the Photon client reports unavailability instead of inventing a miss', () => {
  const photon = stripTsComments(readFileSync(join(FUNCTIONS_DIR, '_shared/photon.ts'), 'utf8'));

  // Behaviour (429 throws on both arms, a miss is null, lang=en on both) is
  // asserted against a faked network in supabase/functions/_shared/photon.test.ts.
  it('routes both arms through one error contract', () => {
    expect(photon).toContain('photon_rate_limited');
    const settles = photon.match(/settle\(r\)/g) ?? [];
    expect(settles.length).toBe(2);
  });

  it('does not swallow its own throws', () => {
    // A `catch { return null }` in the forward client would reinstate the
    // defect: a 429 indistinguishable from "this address does not exist".
    expect(photon).not.toMatch(/catch\s*\{\s*return null\s*\}/);
  });

  it('requests English so regions group', () => {
    expect(photon).toMatch(/photonSearch\(q, \{ caller, lang: 'en'/);
    expect(photon).toMatch(/rawReverse\(lat, lon, \{ caller, lang: 'en' \}\)/);
  });

  it('exposes name, which a settlement-level hit needs', () => {
    expect(photon).toMatch(/name:\s*string \| null/);
    expect(photon).toMatch(/name:\s*s\(p\?\.name\)/);
  });
});
