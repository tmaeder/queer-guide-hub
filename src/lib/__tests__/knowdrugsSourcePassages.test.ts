import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798587633_knowdrugs_source_passages';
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
    expect(sql).toContain(`' Historical source quote (not independently verified): "' || p || '"'`);
    expect(sql).toContain('unnest(g.before_passages)');
    expect(sql).toMatch(/P4 failed/);
  });

  it('checks every passage with the same function the review uses', () => {
    expect(sql).toMatch(/api_private\.missing_tag_passage\(g\.tag_id, g\.passages\) is not null/);
    expect(sql).toMatch(/P1 failed/);
    expect(sql).toMatch(/P2 failed/);
    expect(sql).toMatch(/P3 failed/);
    expect(sql).toMatch(/P5 failed/);
  });

  it('locks exact parent/content snapshots and full pending source receipts', () => {
    expect(sql).toMatch(/order by t\.id for update[\s\S]*order by s\.id for update/);
    expect(sql).toContain('er.h=md5(to_jsonb(s)::text)');
    expect(sql).toContain('et.h=md5(jsonb_build_array');
    expect(sql).toContain('s.review_note is null and s.is_public is false');
    expect(sql).toContain('(select count(*) from _go) <> 404');
    expect(sql).toContain('Stale, missing or changed source/target snapshot; no mappings applied');
    // Drift skips with a warning and empties _go, so nothing is written.
    expect(sql).toContain("raise warning 'Stale, missing or changed source/target snapshot");
    expect(sql).not.toContain("raise exception 'Stale");
    expect(sql).toContain('delete from _go;');
  });

  it('checks removed receipts and preserves all metadata and old passages', () => {
    expect(sql).toContain("to_jsonb(s)-'claim_summary'-'claim_passages'");
    expect(sql).toContain('is distinct from g.before_receipt');
    expect(sql).toContain('s.id is null or s.claim_passages is distinct from g.passages');
    expect(sql).toContain('unnest(g.before_passages)');
    expect(sql).toContain('t.id is null or md5(jsonb_build_array');
  });

  it('maps 404 sources, each with at least one passage', () => {
    const rows = sql.match(/^\s*\('[0-9a-f-]{36}'::uuid, /gm) ?? [];
    expect(rows.length).toBe(404);
    expect(sql).not.toMatch(/array\[\]::text\[\]/);
  });
});
