import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(
  join(
    process.cwd(),
    'supabase',
    'migrations',
    '99991797585170_review_europlus_publisher_verification.sql',
  ),
  'utf8',
);
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const policy = readFileSync(
  join(process.cwd(), 'supabase', 'functions', 'review-automation', 'policy.ts'),
  'utf8',
);

describe('Europlus publisher verification', () => {
  it('allows the source for events and organisations only', () => {
    expect(statements).toContain("when 'organization' then p_source='europlus-fetish-calendar'");
    expect(statements).toMatch(/'queerde','europlus-fetish-calendar'\]\)/);
    expect(statements).not.toMatch(/'venue' then p_source=any\(array\[[^\]]*europlus/);
  });

  it('keeps city-only captures blocked', () => {
    expect(statements).toMatch(
      /or coalesce\(api_private\.europlus_city_placeholder\(\(select x from public\.ingestion_staging x/,
    );
  });

  it('approval needs publisher evidence, never the spreadsheet', () => {
    expect(statements).toContain("'approve_publisher_verified'");
    expect(statements).toContain('not the Europlus spreadsheet');
    expect(policy).toContain('never the import spreadsheet');
  });

  it('jev_apply approves staging only under that policy, for Europlus, never a placeholder', () => {
    const apply = statements.slice(statements.indexOf('v_from := $c$'));
    expect(apply).toContain("k#>>'{payload,publication_policy}'='europlus_publisher_verified:v1'");
    expect(apply).toContain("x.source_name='europlus-fetish-calendar'");
    expect(apply).toContain('not coalesce(api_private.europlus_city_placeholder(x),false)');
    expect(apply).toContain("raise exception 'publication_gate_not_passed'");
  });

  it('every patch asserts its anchor exactly once', () => {
    expect(statements.match(/if v_count <> 1 then raise exception/g)?.length).toBe(4);
  });
});
