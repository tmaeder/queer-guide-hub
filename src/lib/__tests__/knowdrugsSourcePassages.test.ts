import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798573950_knowdrugs_source_passages';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);
// The header quotes the phrases asserted below; strip comments first.
const sql = raw.replace(/--[^\n]*/g, '');

describe(MIGRATION, () => {
  it('audits as this migration', () => {
    expect(sql).toContain(`set_config('app.actor', 'migration:${MIGRATION}', true)`);
  });

  it('never confirms or rejects a source', () => {
    expect(sql).not.toMatch(/set\s+[^;]*verified_at\s*=/i);
    expect(sql).not.toMatch(/rejected_at\s*=\s*now\(\)/i);
    expect(sql).toMatch(
      /where s\.id = g\.source_id and s\.verified_at is null and s\.rejected_at is null/,
    );
  });

  it('only touches entries whose text matches the mapped snapshot', () => {
    expect(sql).toMatch(
      /md5\(coalesce\(t\.short_description,''\) \|\| '\|' \|\| coalesce\(t\.description,''\) \|\| '\|' \|\| coalesce\(t\.long_description,''\)\) = m\.h/,
    );
  });

  it('keeps the old source quote in claim_summary', () => {
    expect(sql).toContain(`' Source quote: "' || g.old_quote || '"'`);
    expect(sql).toMatch(/P4 failed/);
  });

  it('checks every passage with the same function the review uses', () => {
    expect(sql).toMatch(/api_private\.missing_tag_passage\(g\.tag_id, g\.passages\) is not null/);
    expect(sql).toMatch(/P1 failed/);
    expect(sql).toMatch(/P2 failed/);
    expect(sql).toMatch(/P3 failed/);
  });

  it('maps 404 sources, each with at least one passage', () => {
    const rows = sql.match(/^\s*\('[0-9a-f-]{36}'::uuid, /gm) ?? [];
    expect(rows.length).toBe(404);
    expect(sql).not.toMatch(/array\[\]::text\[\]/);
  });
});
