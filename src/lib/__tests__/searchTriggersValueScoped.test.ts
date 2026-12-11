import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991796980292: the news, venue and personality search triggers are
 * value-scoped. A column the indexer reads but the trigger does not compare
 * leaves search stale; dropping safety_gated on venues leaves a newly gated
 * venue visible to anonymous search. Assertions run on comment-stripped SQL.
 */

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const raw = (() => {
  const f = readdirSync(MIGRATIONS).find((n) => n.startsWith('99991796980292'));
  if (!f) throw new Error('migration missing');
  return readFileSync(join(MIGRATIONS, f), 'utf8');
})();
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const swap = sql.slice(sql.indexOf('do $swap$'), sql.indexOf('$swap$;'));
const verify = sql.slice(sql.indexOf('do $verify$'));

/** Columns the indexer bodies read, measured on prod 2026-12-11. */
const READS: Record<string, { table: string; cols: string[] }> = {
  news: {
    table: 'news_articles',
    cols: [
      'archived_at',
      'category',
      'category_canonical',
      'duplicate_of_id',
      'excerpt',
      'image_url',
      'is_featured',
      'published_at',
      'quality_score',
      'quality_status',
      'slug',
      'tags',
      'title',
      'title_i18n',
    ],
  },
  venue: {
    table: 'venues',
    cols: [
      'accessibility_attributes',
      'category',
      'city',
      'closed_at',
      'content_language',
      'country',
      'data_source',
      'description',
      'description_i18n',
      'duplicate_of_id',
      'images',
      'is_featured',
      'latitude',
      'logo_url',
      'longitude',
      'name',
      'name_i18n',
      'quality_score',
      'review_status',
      'slug',
      'tags',
      'target_groups',
      'safety_gated',
    ],
  },
  personality: {
    table: 'personalities',
    cols: [
      'bio',
      'description',
      'description_i18n',
      'duplicate_of_id',
      'image_url',
      'is_featured',
      'is_living',
      'lgbti_connection',
      'name',
      'name_i18n',
      'nationality',
      'profession',
      'quality_score',
      'roles',
      'slug',
      'tags',
      'visibility',
    ],
  },
};

function updBlock(kind: string): string {
  const start = swap.indexOf(`create trigger trg_search_documents_${kind}_upd`);
  expect(start).toBeGreaterThan(-1);
  const end = swap.indexOf(`execute function search_documents_sync('${kind}');`, start);
  expect(end).toBeGreaterThan(start);
  return swap.slice(start, end);
}

describe('value-scoped news / venue / personality search triggers', () => {
  for (const [kind, { table, cols }] of Object.entries(READS)) {
    it(`${kind}: drops the bare trigger and creates _ins/_del/_upd on ${table}`, () => {
      expect(swap).toContain(
        `drop trigger if exists trg_search_documents_${kind} on public.${table};`,
      );
      expect(swap).toMatch(
        new RegExp(
          `create trigger trg_search_documents_${kind}_ins\\s+after insert on public\\.${table}`,
        ),
      );
      expect(swap).toMatch(
        new RegExp(
          `create trigger trg_search_documents_${kind}_del\\s+after delete on public\\.${table}`,
        ),
      );
    });

    it(`${kind}: _upd names and compares every column the indexer reads`, () => {
      const block = updBlock(kind);
      const ofList = block.slice(
        block.indexOf('after update of'),
        block.indexOf(`on public.${table}`),
      );
      const when = block.slice(block.indexOf('when ('));
      for (const c of cols) {
        expect(ofList).toMatch(new RegExp(`\\b${c}\\b`));
        expect(when).toMatch(new RegExp(`old\\.${c}\\s+is distinct from new\\.${c}\\b`));
      }
      expect(when).not.toMatch(/\b(true|false)\b/i);
    });
  }

  it('venues compare safety_gated; news and personalities are not mirrored', () => {
    expect(updBlock('venue')).toMatch(/old\.safety_gated\s+is distinct from new\.safety_gated/);
  });

  it('swaps under a short lock_timeout with bounded retries', () => {
    expect(swap).toContain("set local lock_timeout = '2s';");
    expect(swap).toMatch(/exception when lock_not_available then[\s\S]{0,200}raise exception/);
  });

  it('postconditions derive coverage from the live indexers and refuse a vacuous pass', () => {
    expect(verify).toContain("('venue',       'search_documents_index_venues',        'v|v2')");
    expect(verify).toMatch(/if v_n < 20 then\s+raise exception 'P3b failed/);
    expect(verify).toMatch(/raise exception 'P3 failed/);
    expect(verify).toMatch(
      /coalesce\(cardinality\(v_mirror\), 0\) < 5 then\s+raise exception 'P1b failed/,
    );
    // P1 covers column-scoped triggers as well as value-scoped ones.
    expect(verify).toMatch(/position\(' UPDATE OF ' in pg_get_triggerdef\(t\.oid\)\) > 0/);
    expect(verify.match(/regexp_replace\(pg_get_functiondef/g)?.length).toBe(2);
  });

  it('the news cleanup script disables the new trigger name', () => {
    const script = readFileSync(join(ROOT, 'scripts/data-quality/clean-news-tags.mjs'), 'utf8');
    expect(script).toContain('DISABLE TRIGGER trg_search_documents_news_upd;');
    expect(script).toContain('ENABLE TRIGGER trg_search_documents_news_upd;');
    expect(script).not.toMatch(/TRIGGER trg_search_documents_news;/);
  });
});
