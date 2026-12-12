import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The staging dedup drains timed out because each candidate finder had one step
// that scored its whole table. 99991797094240 indexes both steps and lets the
// marketplace finder use its new trigram index.
const MIGRATION = '99991797094240_dedup_finder_indexes.sql';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');
// The header quotes the old filter and the measurements; assert on SQL only.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const blocks = (tag: string) => {
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const start = sql.indexOf(`do $${tag}$`, from);
    if (start < 0) return out;
    const end = sql.indexOf(`$${tag}$;`, start + 5);
    out.push(sql.slice(start, end));
    from = end + 1;
  }
};
const idx = blocks('idx');
const patch = blocks('patch')[0] ?? '';
const verify = blocks('verify')[0] ?? '';

describe('dedup finder indexes (99991797094240)', () => {
  it('has two index blocks, a patch and a verify block', () => {
    expect(idx).toHaveLength(2);
    expect(patch.length).toBeGreaterThan(200);
    expect(verify.length).toBeGreaterThan(200);
  });

  it('builds a GIN trigram index on marketplace_listings.title_normalized', () => {
    expect(idx[0]).toMatch(
      /create index if not exists marketplace_listings_title_normalized_trgm_idx\s+on public\.marketplace_listings using gin \(title_normalized extensions\.gin_trgm_ops\)/,
    );
  });

  it('builds a btree on dedup_house_number(address) for live venues', () => {
    expect(idx[1]).toMatch(
      /create index if not exists venues_dedup_house_number_idx\s+on public\.venues \(public\.dedup_house_number\(address\)\)\s+where duplicate_of_id is null/,
    );
  });

  it('retries each build for its lock instead of queueing behind a writer', () => {
    for (const b of idx) {
      expect(b).toMatch(/set local lock_timeout = '2s'/);
      expect(b).toMatch(/exception when lock_not_available then/);
      expect(b).toMatch(/if v_attempt >= 20 then\s+raise exception/);
    }
  });

  it('patches the live finder definition, each anchor exactly once', () => {
    expect(patch).toMatch(
      /pg_get_functiondef\(\s*'public\.find_marketplace_duplicate_candidates\(text,text,text,text,text,text,integer\)'::regprocedure\)/,
    );
    expect(patch).toMatch(
      /<> 1 then\s+raise exception 'find_marketplace_duplicate_candidates: anchor % does not occur exactly once'/,
    );
    expect(patch).toMatch(/execute v_new;/);
    expect(patch).not.toMatch(/create or replace function/i);
  });

  it('puts the trigram operator in front of the unchanged exact cut-offs', () => {
    expect(patch).toContain(
      'WHERE m.title_normalized OPERATOR(extensions.%) v_title_norm\\n      AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.80\\n',
    );
    expect(patch).toContain(
      'AND m.title_normalized OPERATOR(extensions.%) v_title_norm\\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.85\\n',
    );
  });

  it('sets each trigram threshold just below its step cut-off, never above it', () => {
    expect(patch).toContain("set_config(''pg_trgm.similarity_threshold'', ''0.79'', true)");
    expect(patch).toContain("set_config(''pg_trgm.similarity_threshold'', ''0.84'', true)");
    // Each threshold sits directly in front of the step it serves.
    expect(patch).toMatch(
      /''0\.79'', true\);\\n {2}RETURN QUERY\\n {4}SELECT m\.id, m\.title, ''title_trigram''/,
    );
    expect(patch).toMatch(
      /''0\.84'', true\);\\n {4}RETURN QUERY\\n {6}SELECT m\.id, m\.title, ''brand_title''/,
    );
  });

  it('verifies both indexes and the patched finder, and raises otherwise', () => {
    expect(verify).toMatch(
      /to_regclass\('public\.marketplace_listings_title_normalized_trgm_idx'\) is null then\s+raise exception/,
    );
    expect(verify).toMatch(
      /to_regclass\('public\.venues_dedup_house_number_idx'\) is null then\s+raise exception/,
    );
    expect(verify).toMatch(/\/ 35 <> 2 then\s+raise exception/);
    expect(verify).toMatch(/'>= 0\.80'.*'>= 0\.85'.*'>= 0\.70'/s);
  });
});
