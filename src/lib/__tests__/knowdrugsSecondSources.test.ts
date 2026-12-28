import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The KnowDrugs second-source pass rewrites entry texts and adds sources, but
 * never verifies a source: a signed-in reviewer does that. A text a reviewer
 * edited after the check is left alone. Checks run over comment-stripped SQL
 * outside the data blocks, so the header and the texts cannot satisfy them.
 */
const MIGRATION = '99991798451676_knowdrugs_second_sources.sql';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', MIGRATION), 'utf8');

const txtStart = raw.indexOf('insert into _txt (id, slug, h, s, d, l) values');
const txtEnd = raw.indexOf('create temporary table _src');
const srcStart = raw.indexOf('insert into _src (tag_id, url, claim, passage) values');
const srcEnd = raw.indexOf('create temporary table _upd');
const textData = raw.slice(txtStart, txtEnd);
const sourceData = raw.slice(srcStart, srcEnd);
const logic = (raw.slice(0, txtStart) + raw.slice(txtEnd, srcStart) + raw.slice(srcEnd)).replace(
  /--[^\n]*/g,
  '',
);

const textRows = textData.match(/^ {2}\('[0-9a-f-]{36}'::uuid/gm) ?? [];
const sourceRows = sourceData.match(/^ {2}\('[0-9a-f-]{36}'::uuid, '([^']*)'/gm) ?? [];

describe('knowdrugs second sources', () => {
  it('finds its data blocks', () => {
    expect(txtStart).toBeGreaterThan(0);
    expect(srcStart).toBeGreaterThan(txtStart);
    expect(textRows.length).toBe(155);
    expect(sourceRows.length).toBe(181);
  });

  it('runs as a named migration actor, not as a system job', () => {
    expect(logic).toContain(
      "set_config('app.actor', 'migration:99991798451676_knowdrugs_second_sources', true)",
    );
    expect(logic).not.toMatch(/'system:/);
  });

  it('only rewrites a text that still equals the checked snapshot', () => {
    const update = logic.slice(logic.indexOf('update public.unified_tags t'));
    expect(logic).toMatch(
      /md5\(coalesce\(t\.short_description,''\) \|\| '\|' \|\| coalesce\(t\.description,''\) \|\| '\|' \|\| coalesce\(t\.long_description,''\)\) = x\.h/,
    );
    expect(update.slice(0, update.indexOf(';\n'))).toContain('x.id in (select id from _upd)');
  });

  it('adds sources unverified and private', () => {
    const insert = logic.slice(logic.indexOf('insert into public.tag_sources'));
    const stmt = insert.slice(0, insert.indexOf(';\n'));
    expect(stmt).toContain("'editorial:medical'");
    expect(stmt).not.toContain('verified_at');
    expect(stmt).toMatch(/false, now\(\)/);
    expect(logic).not.toMatch(/set\s+verified_at/);
    expect(logic).not.toContain('review_tag_sources');
    expect(logic).not.toMatch(/source_review_status\s*=/);
  });

  it('every added source has a web address and a claim', () => {
    for (const row of sourceRows) expect(row).toMatch(/'https?:\/\//);
    expect(sourceData).not.toMatch(/::uuid, '[^']*', ''/);
  });

  it('narrows only the unverified factsheet claim it replaces', () => {
    const upd = logic.slice(logic.indexOf('update public.tag_sources ts'));
    const stmt = upd.slice(0, upd.indexOf(';\n'));
    expect(stmt).toContain('ts.verified_at is null');
    expect(stmt).toContain("ts.claim_summary = 'Fact check for the whole entry; text is our own.'");
  });

  it('checks its end state', () => {
    for (const p of ['P1 failed', 'P2 failed', 'P3 failed', 'P4 failed', 'P5 failed']) {
      expect(logic).toContain(p);
    }
  });

  it('keeps the NBOH overdose warning on 25I-NBOH', () => {
    const row = textData.slice(textData.indexOf("'25i-nboh'"));
    expect(row.slice(0, row.indexOf('\n'))).toContain('linked to deaths');
  });
});
