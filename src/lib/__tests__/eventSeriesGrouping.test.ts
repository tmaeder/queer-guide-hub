import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Recurring-series collapse in the events feed, pinned.
 *
 * 2,181 of 3,076 upcoming live events (70.9%) were repeat dates of 289
 * same-title/same-city groups — a Zürich library's opening hours appeared 112
 * times. The dedup engine correctly refuses to merge them, so the feed read as
 * broken while every layer behaved as designed.
 *
 * The measurement that shaped this is the one worth defending: within a series the
 * rows are NOT redundant. "Pride and Prejudice" (20 rows) carries 20 distinct
 * descriptions, and `count(distinct ticket_url) = row count` on nearly every
 * series. `event_occurrences` has no ticket column, so a merge would destroy
 * per-date content and 112 booking links. Hence GROUPING, never merging — and the
 * assertions below are what stop a later change from quietly turning it back into
 * a merge or into a silent disappearance.
 *
 * Each assertion was mutation-tested against a scratch copy: breaking the
 * predicate it guards makes the test fail. A guard that passes on the broken input
 * guards nothing.
 *
 * Text check against the migrations directory — no credentials, same pattern as
 * `src/lib/__tests__/dedupEventArms.test.ts`.
 */

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');

/**
 * Strip `--` comments before scanning. These migrations carry long rationale
 * headers that quote the very SQL they explain, so an unstripped scan happily
 * matches the PROSE and reports a predicate present that the function does not
 * contain. Caught live: the collapse-clause assertion below matched the header's
 * `AND (e.series_next OR ...)` while the real clause was never checked.
 */
function stripSqlComments(sql: string): string {
  return sql.replace(/^\s*--.*$/gm, '');
}

function latestDefinitionOf(fn: string): string {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of [...files].reverse()) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    if (
      new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+public\\.${fn}\\s*\\(`, 'i').test(sql)
    )
      return stripSqlComments(sql);
  }
  throw new Error(`no migration defines ${fn}`);
}

function latestMigrationMatching(pattern: RegExp): string {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of [...files].reverse()) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    const body = stripSqlComments(sql);
    if (pattern.test(body)) return body;
  }
  throw new Error(`no migration matches ${pattern}`);
}

describe('run_event_series_recompute', () => {
  const sql = latestDefinitionOf('run_event_series_recompute').toLowerCase();

  it('groups on despaced title + city + venue, not on title alone', () => {
    // Title alone would fuse two different venues' identically-named nights into
    // one series and hide a real event. "Sunday Sex" in Berlin genuinely runs at
    // two venues and must stay two series.
    expect(sql).toMatch(/dedup_despace\(e\.title\)/);
    expect(sql).toMatch(/coalesce\(e\.city_id::text/);
    expect(sql).toMatch(/coalesce\(e\.venue_id::text/);
  });

  it('requires at least 3 members to call something a series', () => {
    // >=2 hides only 83 more rows and is exactly where "series or duplicate pair?"
    // is ambiguous — that question belongs to the dedup engine.
    expect(sql).toMatch(/having\s+count\(\*\)\s*>=\s*3/);
  });

  it('breaks representative ties on id so the choice cannot flip between runs', () => {
    // Two occurrences sharing a timestamp would otherwise alternate as the
    // representative, churning the UNSCOPED search-reindex trigger forever.
    expect(sql).toMatch(/order\s+by\s+l\.start_date,\s*l\.id/);
  });

  it('only writes rows whose grouping actually changed', () => {
    // trg_search_documents_event is AFTER INSERT OR DELETE OR UPDATE with no
    // `UPDATE OF`, so every row written here enqueues a search reindex.
    expect(sql).toMatch(/is\s+distinct\s+from/);
  });

  it('resets rows whose date has passed instead of leaving stale grouping', () => {
    expect(sql).toMatch(/e\.start_date\s*<\s*now\(\)/);
  });

  it('is not callable by anon or authenticated', () => {
    const migration = latestMigrationMatching(
      /create\s+or\s+replace\s+function\s+public\.run_event_series_recompute/i,
    ).toLowerCase();
    expect(migration).toMatch(/revoke\s+all\s+on\s+function\s+public\.run_event_series_recompute/);
    expect(migration).toMatch(/grant\s+execute[\s\S]{0,120}to\s+service_role/);
  });
});

describe('events.series_next column', () => {
  const migration = latestMigrationMatching(/add column if not exists series_next/i).toLowerCase();

  it('defaults to true so an unclassified or brand-new row is never hidden', () => {
    // The flag may only ever hide a row it positively identified as a repeat. A
    // false default would hide every row inserted between two recompute runs.
    expect(migration).toMatch(/series_next\s+boolean\s+not\s+null\s+default\s+true/);
  });

  it('asserts every series keeps exactly one visible representative', () => {
    // A series with zero representatives vanishes from the feed entirely — the one
    // way this feature can lose content rather than group it.
    expect(migration).toMatch(/reps\s*<>\s*1/);
  });

  it('fails when the recompute grouped nothing at all', () => {
    // Positive control: "no bad series" also passes on a corpus where nothing was
    // grouped, which is precisely the state the migration exists to change.
    expect(migration).toMatch(/v_hidden\s*=\s*0/);
  });
});

describe('search_events', () => {
  const sql = latestDefinitionOf('search_events');
  const lower = sql.toLowerCase();

  it('excludes merged duplicates', () => {
    // This RPC filtered `status = 'active'` and nothing else, so 598 upcoming
    // events already merged into another row were still served — while the sibling
    // PostgREST path in useEvents.tsx had always excluded them. The dedup engine's
    // entire output was invisible on the city-filtered feed.
    expect(lower).toMatch(/e\.duplicate_of_id\s+is\s+null/);
  });

  it('collapses a series only when no date window was requested', () => {
    // Hiding occurrences inside a range the reader explicitly asked for would drop
    // dates they came to see. The condition must therefore release the collapse
    // when p_start or p_end is supplied, or when past events are included.
    // A window from the anchor, NOT a non-greedy match to the first `)` — that
    // stops inside `coalesce(p_include_past, false)` and never reaches the
    // p_start/p_end arms, so the assertion silently checks a truncated clause.
    const idx = lower.indexOf('e.series_next');
    expect(idx, 'series_next collapse clause not found').toBeGreaterThan(-1);
    const text = lower.slice(idx, idx + 240);
    expect(text).toMatch(/p_start\s+is\s+not\s+null/);
    expect(text).toMatch(/p_end\s+is\s+not\s+null/);
    expect(text).toMatch(/coalesce\(p_include_past,\s*false\)/);
  });

  const regression = stripSqlComments(
    readFileSync(join(process.cwd(), 'supabase/tests/events_festival_discovery.sql'), 'utf8'),
  ).toLowerCase();

  it('verifies the whole browse corpus, including duplicates and programme children', () => {
    expect(regression).toMatch(/search_events\(p_limit\s*=>\s*1000000\)/);
    expect(regression).toContain("s.event->>'parent_event_id' is not null");
    expect(regression).toContain("s.event->>'duplicate_of_id' is not null");
    expect(regression).toMatch(/if count_rows\s*<>\s*0 then raise exception/);
  });

  it('refuses to pass when no positive-control child or matching search result exists', () => {
    expect(regression).toMatch(/if child.id is null then raise exception/);
    expect(regression).toMatch(/if count_rows\s*<>\s*1 then raise exception/);
    expect(regression).toMatch(/if result is null then raise exception/);
  });

  it('expands matching programme children independently of recurring-series collapse', () => {
    const seriesStart = lower.indexOf('and (e.series_next');
    const childStart = lower.indexOf('and (e.parent_event_id');
    expect(seriesStart).toBeGreaterThan(-1);
    expect(childStart).toBeGreaterThan(seriesStart);
    const series = lower.slice(seriesStart, childStart);
    expect(series).not.toMatch(/p_search|p_event_type|p_tags/);
    const children = lower.slice(childStart, lower.indexOf('and (case when', childStart));
    expect(children).toContain("nullif(btrim(p_search), '') is not null");
    expect(children).toContain("nullif(p_event_type, '') is not null");
    expect(children).toContain('cardinality(p_tags) > 0');
    expect(children).toContain('p_start is not null');
    expect(children).toContain('p_end is not null');
  });

  it('uses city_id first and only falls back to exact city text with country evidence', () => {
    expect(lower).toMatch(/e\.city_id\s*=\s*p_city_id/);
    expect(lower).toMatch(/e\.city_id\s+is\s+null/);
    expect(lower).toMatch(/p_country_id\s+is\s+not\s+null/);
    expect(lower).toMatch(/e\.country_id\s*=\s*p_country_id/);
    expect(lower).toMatch(
      /immutable_unaccent\(lower\(btrim\(e\.city\)\)\)\s*=\s*public\.immutable_unaccent\(lower\(btrim\(p_city\)\)\)/,
    );
  });

  it('does not permit a fuzzy namesake fallback when city_id is supplied', () => {
    const idBranch = lower.slice(
      lower.indexOf('(p_city_id is not null'),
      lower.indexOf('or (p_city_id is null'),
    );
    expect(idBranch).not.toMatch(/ilike/);
  });
});

describe('run_event_programme_link', () => {
  const sql = latestDefinitionOf('run_event_programme_link').toLowerCase();

  it('subtracts the city name tokens from the shared-token evidence', () => {
    // THE correctness guard. Same city_id is already a precondition of the join,
    // so a token contributed by the city NAME is guaranteed rather than
    // informative. Without this subtraction the rule yields 15 pairs of which 7
    // are wrong — "Halloween Alegria, New York" adopting "Village Halloween
    // Parade New York" on {new, york}, three unrelated Folsom parties on {san,
    // francisco}, and "Atlanta Pride Circuit Party" adopting "Atlanta Pride 2026"
    // BACKWARDS. With it: 8 pairs, all 8 correct.
    expect(sql).toMatch(/except\s+select\s+unnest\(p\.city_toks\)/);
    expect(sql).toMatch(/dedup_core_tokens\(ci\.name\)/);
  });

  it('requires at least 2 tokens of real evidence', () => {
    expect(sql).toMatch(/\)\s*\)\s*>=\s*2/);
  });

  it('blocks a child that has more than one candidate umbrella', () => {
    // A wrong parent is not self-correcting, and span-containment alone cannot
    // resolve direction. Block rather than guess.
    expect(sql).toMatch(/n_parents\s*=\s*1/);
  });

  it('reports blocked children instead of silently dropping them', () => {
    // A run that links nothing because everything was ambiguous must not read the
    // same as a run with nothing to do.
    expect(sql).toMatch(/n_parents\s*>\s*1/);
  });

  it('refuses to build a two-level chain', () => {
    // events_programme_depth_guard() raises on a grandchild, so the parent must be
    // top-level and the child must not already be a parent.
    expect(sql).toMatch(/p\.parent_event_id\s+is\s+null/);
    expect(sql).toMatch(
      /not\s+exists\s*\(\s*select\s+1\s+from\s+public\.events\s+x\s+where\s+x\.parent_event_id\s*=\s*c\.id/,
    );
  });

  it('uses array_agg rather than min() on a uuid', () => {
    // `min(uuid)` does not exist in Postgres.
    expect(sql).toMatch(/array_agg\(parent_id\s+order\s+by\s+parent_id\)/);
    expect(sql).not.toMatch(/min\(parent_id\)/);
  });

  it('is not callable by anon or authenticated', () => {
    // CREATE OR REPLACE retains the established ACL. Check the most recent
    // explicit permission change, rather than demanding duplicated grants in
    // every function-body repair.
    const migration = latestMigrationMatching(
      /(?:revoke|grant)\s+(?:all|execute)\s+on\s+function\s+public\.run_event_programme_link\s*\(/i,
    ).toLowerCase();
    expect(migration).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.run_event_programme_link\([^)]*\)\s+from\s+public,\s*anon,\s*authenticated/,
    );
    expect(migration).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.run_event_programme_link\([^)]*\)\s+to\s+service_role/,
    );
    expect(migration).not.toMatch(
      /grant\s+(?:execute|all)\s+on\s+function\s+public\.run_event_programme_link\([^)]*\)\s+to\s+[^;]*\b(?:public|anon|authenticated)\b/,
    );
    expect(sql).toMatch(/create\s+or\s+replace\s+function\s+public\.run_event_programme_link\s*\(/);
  });

  it('names the NOT NULL trigger column when registering its cron', () => {
    // 20320201100000 omitted it, the INSERT aborted, db push rolled back the whole
    // migration including its ALTER TABLE, and prod served a frontend against a
    // column that did not exist.
    const migration = latestMigrationMatching(
      /insert\s+into\s+public\.admin_automations[\s\S]*'event_programme_link'/i,
    ).toLowerCase();
    expect(migration).toMatch(/insert\s+into\s+public\.admin_automations[\s\S]{0,200}trigger/);
  });

  it('asserts the reported lila case specifically', () => {
    const migration = latestMigrationMatching(
      /insert\s+into\s+public\.admin_automations[\s\S]*'event_programme_link'/i,
    ).toLowerCase();
    expect(migration).toMatch(/lila-queer-festival/);
    expect(migration).toMatch(/v_lila\s*<>\s*3/);
  });
});
