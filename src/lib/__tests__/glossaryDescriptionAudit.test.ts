import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for the glossary description audit. Comment lines are stripped so the
// header's own counts and examples cannot satisfy an assertion.
const MIGRATION = '99991797550008_glossary_description_audit.sql';

const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

const slice = (from: string, to: string) => {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to, start + from.length);
  expect(start, `missing ${from}`).toBeGreaterThan(-1);
  expect(end, `missing ${to}`).toBeGreaterThan(start);
  return sql.slice(start, end);
};

const fills = slice('insert into _desc_fill', 'update unified_tags t\nset description');
const summaries = slice('insert into _summary_fix', 'update unified_tags t\nset short_description');

describe('glossary description audit', () => {
  it('fills 26 descriptions, only where the description is empty', () => {
    expect(fills.match(/^\('[a-z0-9-]+',$/gm)?.length).toBe(26);
    expect(sql).toMatch(
      /from _desc_fill f\s+where t\.slug = f\.slug and t\.status = 'active'\s+and coalesce\(btrim\(t\.description\), ''\) = '';/,
    );
  });

  it('never overwrites an existing summary when filling', () => {
    expect(sql).toMatch(
      /short_description = coalesce\(nullif\(btrim\(t\.short_description\), ''\), f\.summ\)/,
    );
  });

  it('replaces only the exact non-definition each summary carried', () => {
    expect(summaries.match(/^ {2}\('[a-z0-9-]+',/gm)?.length).toBe(10);
    expect(sql).toMatch(/and btrim\(t\.short_description\) = f\.old_text;/);
  });

  it('declares the migration actor for human-reviewed rows', () => {
    expect(sql).toMatch(
      /set_config\('app\.actor', 'migration:99991797550008_glossary_description_audit', true\)/,
    );
  });

  it('asserts the reached state', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition A/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition B/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition C/);
    expect(verify).not.toMatch(/where false|and false/);
  });
});
