import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991797584879_review_default_deny.sql'),
  'utf8',
);
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const fn = sql.slice(
  sql.indexOf('create or replace function api_private.run_review_default_deny'),
  sql.indexOf('revoke all on function api_private.run_review_default_deny'),
);

describe('review default deny', () => {
  it('only ever rejects: no approve path, no publish', () => {
    expect(fn).not.toMatch(/"action":"approve"/);
    expect(fn).not.toMatch(/review_status\s*=\s*'approved'/);
    expect(fn.match(/"action":"reject"/g)?.length).toBe(2);
  });

  it('keeps private, geography and mandatory-publication work with a person', () => {
    for (const q of [
      'moderation',
      'submissions',
      'geography',
      'venue-kind',
      'sensitive-tags',
      'content',
    ]) {
      expect(fn).toContain(`'${q}'`);
    }
    expect(fn).toContain('not (wl.source_keys && human_only)');
    expect(fn).toContain("coalesce(wl.outcome->>'reason','') <> all(keep_reasons)");
    expect(fn).toContain("'source_not_authorized'");
  });

  it('only acts on blocked cases that still need a person', () => {
    expect(fn).toContain("wl.work_stage = 'blocked'");
    expect(fn).toMatch(/and api_private\.admin_review_needs_human\(/);
  });

  it('records every close as an automation decision and is internal-only', () => {
    expect(fn).toMatch(/values \('review-case', c\.id, null, 'reject', v_note, 'automation'\)/);
    expect(fn).toMatch(
      /if auth\.uid\(\) is not null then raise exception 'Internal actor required'/,
    );
    expect(sql).toMatch(
      /revoke all on function api_private\.run_review_default_deny\(integer,boolean\) from public, anon, authenticated, service_role/,
    );
  });

  it('a failing member leaves its case open instead of aborting the batch', () => {
    expect(fn).toMatch(/exception when others then\s+v_skipped := v_skipped \+ 1;/);
  });
});
