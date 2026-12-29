import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import type { FilterOperator } from './fieldCapabilities';
import type { Filter, SortSpec } from './viewSpec';

/**
 * Translate a view spec's filters and sorts into PostgREST calls.
 *
 * Pure in the sense that matters: it only calls methods on the builder it is
 * handed, so it can be tested against a recording stub with no network. That
 * matters because this is the one place a filter can silently do nothing — the
 * previous implementation had five hard-coded type branches and quietly
 * skipped anything else, so `country_autocomplete` / `url` / `textarea` /
 * `unified_tag` filters rendered a control and never touched the query.
 *
 * Callers MUST pass filters that have already been through `normalizeSpec`;
 * field names reach PostgREST verbatim.
 */

/** The subset of the supabase-js builder used here. Lets tests pass a stub. */
export interface QueryBuilderLike<T = unknown> {
  eq(col: string, v: unknown): T;
  neq(col: string, v: unknown): T;
  gt(col: string, v: unknown): T;
  gte(col: string, v: unknown): T;
  lt(col: string, v: unknown): T;
  lte(col: string, v: unknown): T;
  ilike(col: string, v: string): T;
  not(col: string, op: string, v: unknown): T;
  is(col: string, v: null): T;
  in(col: string, v: readonly unknown[]): T;
  contains(col: string, v: readonly unknown[]): T;
  overlaps(col: string, v: readonly unknown[]): T;
  order(col: string, opts: { ascending: boolean }): T;
  /** Needed for NULL-safe negation — see applyArchivedView. `referencedTable`
   *  scopes the OR to an embedded resource — see applyEmbeddedLiveScope. */
  or(filters: string, opts?: { referencedTable?: string }): T;
}

export function applyContentScope<T extends Pick<QueryBuilderLike<T>, 'or'>>(
  query: T,
  config: ContentTypeConfig,
): T {
  return config.listScope ? query.or(config.listScope) : query;
}

/** PostgREST treats `%` and `_` as wildcards; a user typing them means them literally. */
function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Quote each OR value so names/domains containing PostgREST syntax stay literal. */
export function applyContentSearch<T extends QueryBuilderLike<T>>(
  query: T,
  config: ContentTypeConfig,
  search: string,
): T {
  if (!search) return query;
  if (!config.listSearchFields?.length) return query.ilike(config.titleField, `%${search}%`);
  const pattern = `%${escapeLike(search)}%`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return query.or(config.listSearchFields.map((field) => `${field}.ilike."${pattern}"`).join(','));
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined && v !== '');
  if (value === null || value === undefined || value === '') return [];
  return [value];
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * A native date input selects a calendar day, not a moment. The CMS list
 * displays timestamps in the viewer's local timezone (relativeTime and its
 * toLocaleString tooltip). Convert that same local day's two midnight
 * boundaries to UTC instants for PostgREST. Calendar arithmetic, rather than
 * adding 24 hours, handles 23/25-hour days at daylight-saving transitions.
 * DATE columns retain their literal calendar-date comparisons.
 */
function localCalendarDay(value: unknown): { start: string; end: string } | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const start = new Date(`${value}T00:00:00`);
  const [year, month, day] = value.split('-').map(Number);
  if (
    start.getFullYear() !== year ||
    start.getMonth() + 1 !== month ||
    start.getDate() !== day
  ) {
    return undefined;
  }

  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  end.setHours(0, 0, 0, 0);
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Apply one filter. Returns the builder unchanged when the filter has no usable
 * value, so a half-typed row never truncates the result set.
 */
export function applyFilter<T extends QueryBuilderLike<T>>(
  query: T,
  filter: Filter,
  fieldType?: FieldConfig['type'],
): T {
  const { field, op, value } = filter;

  switch (op) {
    // Presence checks carry no value by design.
    case 'is_empty':
      return query.is(field, null);
    case 'is_not_empty':
      return query.not(field, 'is', null);
    case 'is_true':
      return query.eq(field, true);
    case 'is_false':
      return query.eq(field, false);
    default:
      break;
  }

  if (op === 'between') {
    const range = (value ?? {}) as { from?: unknown; to?: unknown; min?: unknown; max?: unknown };
    const lo = range.from ?? range.min;
    const hi = range.to ?? range.max;
    let q = query;
    const loDay = fieldType === 'datetime' ? localCalendarDay(lo) : undefined;
    const hiDay = fieldType === 'datetime' ? localCalendarDay(hi) : undefined;
    if (!isBlank(lo)) q = q.gte(field, loDay?.start ?? lo);
    if (hiDay) q = q.lt(field, hiDay.end);
    else if (!isBlank(hi)) q = q.lte(field, hi);
    return q;
  }

  if (op === 'in' || op === 'not_in' || op === 'has_any' || op === 'has_all') {
    const list = asArray(value);
    // An empty set would otherwise mean "match nothing", which reads as a bug
    // to someone who just opened the picker and has not chosen yet.
    if (list.length === 0) return query;
    if (op === 'in') return query.in(field, list);
    if (op === 'not_in') return query.not(field, 'in', `(${list.join(',')})`);
    // Array columns: has_all is containment, has_any is overlap.
    return op === 'has_all' ? query.contains(field, list) : query.overlaps(field, list);
  }

  if (isBlank(value)) return query;

  switch (op) {
    case 'eq':
      return query.eq(field, value);
    case 'on': {
      const day = fieldType === 'datetime' ? localCalendarDay(value) : undefined;
      return day ? query.gte(field, day.start).lt(field, day.end) : query.eq(field, value);
    }
    case 'neq':
      return query.neq(field, value);
    case 'gt':
      return query.gt(field, value);
    case 'gte':
    case 'after':
      return query.gte(field, value);
    case 'lt':
      return query.lt(field, value);
    case 'lte':
    case 'before':
      return query.lte(field, value);
    case 'contains':
      return query.ilike(field, `%${escapeLike(String(value))}%`);
    case 'not_contains':
      return query.not(field, 'ilike', `%${escapeLike(String(value))}%`);
    case 'starts_with':
      return query.ilike(field, `${escapeLike(String(value))}%`);
    default:
      // Unreachable for a normalized spec. Returning the query unchanged beats
      // throwing inside a data fetch.
      return query;
  }
}

export function applyFilters<T extends QueryBuilderLike<T>>(
  query: T,
  filters: Filter[],
  fields: readonly Pick<FieldConfig, 'name' | 'type'>[] = [],
): T {
  return filters.reduce<T>(
    (q, f) => applyFilter(q, f, fields.find((field) => field.name === f.field)?.type),
    query,
  );
}

/**
 * Apply an ordered sort list. Array order IS precedence — PostgREST honours the
 * order in which `.order()` is called.
 */
export function applySorts<T extends QueryBuilderLike<T>>(
  query: T,
  sorts: SortSpec[],
  resolveField: (field: string) => string,
): T {
  return sorts.reduce<T>(
    (q, s) => q.order(resolveField(s.field), { ascending: s.dir === 'asc' }),
    query,
  );
}

/** Human label for an operator, used by the builder UI and by tests. */
export const OPERATOR_LABELS: Record<FilterOperator, string> = {
  eq: 'is',
  neq: 'is not',
  contains: 'contains',
  not_contains: 'does not contain',
  starts_with: 'starts with',
  gt: 'greater than',
  gte: 'at least',
  lt: 'less than',
  lte: 'at most',
  between: 'between',
  in: 'is any of',
  not_in: 'is none of',
  has_any: 'has any of',
  has_all: 'has all of',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
  is_true: 'is yes',
  is_false: 'is no',
  before: 'before',
  after: 'after',
  on: 'on',
};

// ── Archived view ──────────────────────────────────────────────────

/** Which slice of the list to show. Defaults to `live` everywhere. */
export type ArchivedView = 'live' | 'archived' | 'all';

/**
 * Restrict the list to live or archived rows.
 *
 * Two predicates, because the schema has two shapes and collapsing them was
 * never an option: `equals` covers the status-enum conventions
 * (`review_status='archived'`, `shell_status='ghost'`, `status='cancelled'`),
 * `present` covers the `archived_at` timestamp hotels/news/groups carry.
 *
 * The `live` arm of `equals` is NULL-SAFE on purpose. `status <> 'archived'`
 * evaluates to NULL for a NULL status, so PostgREST drops those rows — and the
 * columns involved are nullable on several of these tables, so a bare `.neq()`
 * would silently hide every row that has never had a status set. That is the
 * same defect this codebase already fixed once in `usePageFetchers`
 * (`status.is.null,status.neq.cancelled`), and it fails in the most
 * expensive direction: the list looks empty rather than wrong.
 */
export function applyArchivedView<T extends QueryBuilderLike<T>>(
  query: T,
  archive: { column: string; value?: string; predicate?: 'equals' | 'present' } | undefined,
  view: ArchivedView,
): T {
  if (!archive || view === 'all') return query;

  if (archive.predicate === 'present') {
    return view === 'archived'
      ? query.not(archive.column, 'is', null)
      : query.is(archive.column, null);
  }

  // An `equals` archive with no value cannot be expressed; leave the list alone
  // rather than inventing a predicate. lifecycleCapability.test.ts already
  // rejects that shape in the registry, so this is belt-and-braces.
  if (!archive.value) return query;

  return view === 'archived'
    ? query.eq(archive.column, archive.value)
    : query.or(`${archive.column}.is.null,${archive.column}.neq.${archive.value}`);
}

// ── Merged view ────────────────────────────────────────────────────

/** Which slice of the list to show. Defaults to `unmerged` everywhere. */
export type MergedView = 'unmerged' | 'merged' | 'all';

/**
 * Hide rows that were soft-merged into another row.
 *
 * Every PUBLIC read path already does this — `cities_directory`, `usePlaces`,
 * `useDirectory`, `sitemap-places`, the search indexer all carry
 * `duplicate_of_id is null`. The admin CMS list was the one layer reading raw,
 * which is how "Freisenbruch, Essen" and "Rüttenscheid, Essen" kept sitting
 * beside Essen months after `merge_cities` folded them into it, and how 15,994
 * merged rows across nine types stayed on screen (venues 11,062, marketplace
 * 2,898, events 964, news 566, cities 321, personalities 123, orgs 54,
 * milestones 5, hotels 1, measured on prod).
 *
 * Unlike `applyArchivedView`'s `equals` shape this is NULL-safe BY
 * CONSTRUCTION: `.is(col,null)` and `.not(col,'is',null)` are exact
 * complements over every row, so the `.or('c.is.null,c.neq.v')` dance the
 * archived view needs has nothing to fix here. Two tempting "improvements" are
 * both wrong — rewriting the unmerged arm as `.neq()` has nothing to compare
 * against and resurrects the NULL-drop bug, and expressing merged-ness through
 * the archive block's `shell_status` misses 274 of 321 merged cities (see
 * `MergeCapability.column`).
 *
 * `merge` undefined means the table has no such column, and then NO predicate
 * is emitted. That arm is load-bearing: `loadAllTypes` iterates every registry
 * type, including tags/guides/pages/redirects/vocabularies, and only logs the
 * PostgREST error — so a predicate against a missing column there would drop
 * that whole type from All content with nothing on screen to say so.
 */
export function applyMergedView<T extends QueryBuilderLike<T>>(
  query: T,
  merge: { column: string } | undefined,
  view: MergedView,
): T {
  if (!merge || view === 'all') return query;

  return view === 'merged' ? query.not(merge.column, 'is', null) : query.is(merge.column, null);
}

// ── Embedded live scope ────────────────────────────────────────────

/**
 * Scope an embedded resource in a list select (e.g. the `venues(count)` on the
 * Cities list) to the rows the embedded type's OWN list shows by default:
 * not archived, not merged away.
 *
 * Without it the count and the list it links to disagree — measured on prod,
 * Berlin read 1,242 venues while the Venues list filtered to Berlin showed 869,
 * because the raw embed counts every merged duplicate and archived row.
 *
 * The predicates are DERIVED from the embedded type's `merge` and
 * `lifecycle.archive` config rather than restated here, so the count follows
 * the list if either definition changes. Same NULL-safety as
 * `applyArchivedView`: the `equals` arm is `col.is.null,col.neq.v`, scoped to
 * the embed through `referencedTable`, because a top-level `.or()` cannot see
 * an embedded column.
 */
export function applyEmbeddedLiveScope<T extends QueryBuilderLike<T>>(
  query: T,
  embed: string,
  type: {
    merge?: { column: string };
    lifecycle?: {
      archive?: { column: string; value?: string; predicate?: 'equals' | 'present' };
    };
  },
): T {
  let q = query;
  if (type.merge) q = q.is(`${embed}.${type.merge.column}`, null);
  const archive = type.lifecycle?.archive;
  if (archive) {
    if (archive.predicate === 'present') {
      q = q.is(`${embed}.${archive.column}`, null);
    } else if (archive.value) {
      q = q.or(`${archive.column}.is.null,${archive.column}.neq.${archive.value}`, {
        referencedTable: embed,
      });
    }
  }
  return q;
}

// ── Filters through a child table ──────────────────────────────────

/**
 * Rewrite filters on `embeddedFilter` fields into PostgREST embedded filters.
 *
 * `select` gains one `!inner` embed per such filter, aliased `ef_<field>`, so
 * only parents with at least one matching child survive, and the filter field
 * becomes `ef_<field>.<column>`. PostgREST returns each parent once whatever
 * the number of matching children. Call `applyEmbeddedFilterScopes` after the
 * filters so the child's merged/archived rows cannot satisfy the match.
 *
 * The embed must be part of `select` before any filter is applied, which is
 * why this returns the select string rather than taking a builder.
 */
export function resolveEmbeddedFilters(
  select: string,
  filters: Filter[],
  fields: FieldConfig[],
): {
  select: string;
  filters: Filter[];
  scopes: Array<{ alias: string; scope: NonNullable<FieldConfig['embeddedFilter']>['scope'] }>;
} {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const embeds: string[] = [];
  const scopes: Array<{
    alias: string;
    scope: NonNullable<FieldConfig['embeddedFilter']>['scope'];
  }> = [];
  const out = filters.map((f) => {
    const ef = byName.get(f.field)?.embeddedFilter;
    if (!ef) return f;
    const alias = `ef_${f.field}`;
    if (!embeds.some((e) => e.startsWith(`${alias}:`))) {
      embeds.push(`${alias}:${ef.table}${ef.fk ? `!${ef.fk}` : ''}!inner(${ef.column})`);
      scopes.push({ alias, scope: ef.scope });
    }
    return { ...f, field: `${alias}.${ef.column}` };
  });
  return {
    select: embeds.length ? [select, ...embeds].join(',') : select,
    filters: out,
    scopes,
  };
}

/** Exclude merged/archived children from every embedded filter. */
export function applyEmbeddedFilterScopes<T extends QueryBuilderLike<T>>(
  query: T,
  scopes: ReturnType<typeof resolveEmbeddedFilters>['scopes'],
): T {
  return scopes.reduce<T>(
    (q, { alias, scope }) => (scope ? applyEmbeddedLiveScope(q, alias, scope) : q),
    query,
  );
}
