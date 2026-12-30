import type { ContentTypeConfig, FieldConfig } from '@/types/cms';
import { capabilitiesFor, type FilterOperator } from './fieldCapabilities';
import type { ContentView } from './types';

/**
 * The saved shape of a view: what to show, what to filter, how to sort, how to
 * group. Pure — no React, no supabase — so the rules below are unit-testable.
 */

export interface Filter {
  /** Stable identity. Two filters on the same field are legal, so the field
   *  name cannot be the React key or editing one would edit both. */
  id: string;
  field: string;
  op: FilterOperator;
  value?: unknown;
  /** Display-only text for the applied-filter chip, e.g. a city name where
   *  `value` is its uuid. Never reaches the query. */
  label?: string;
}

export interface SortSpec {
  field: string;
  dir: 'asc' | 'desc';
}

export interface ViewSpec {
  kind: ContentView;
  /** Ordered AND visible. This array IS the column order; there is no second
   *  ordering array to drift from it. */
  columns: string[];
  filters: Filter[];
  sorts: SortSpec[];
  groupBy: string | null;
  /** null means the record's updated_at. */
  dateField: string | null;
  /**
   * Saved search term. Empty for a fresh view.
   *
   * Note the tradeoff this accepts: switching to a view that carries a term
   * re-applies it, so a view can legitimately show fewer rows than the same
   * filters alone would. The search box always shows the active term, so it is
   * visible rather than hidden state.
   */
  search: string;
}

export const VIEW_KINDS: ContentView[] = ['table', 'gallery', 'board', 'timeline', 'calendar'];

/** Caps mirrored by the DB CHECK, so a spec that saves also loads. */
export const SPEC_LIMITS = { columns: 60, filters: 25, sorts: 5 } as const;

/** Essential properties are an admin invariant, not a view preference. */
export function essentialListColumns(config: ContentTypeConfig | null): string[] {
  return (config?.fields ?? [])
    .filter((field) => field.essentialInList && capabilitiesFor(field).displayable)
    .map((field) => field.name);
}

function withEssentialColumns(columns: string[], config: ContentTypeConfig | null): string[] {
  const essential = essentialListColumns(config);
  return [...essential, ...columns.filter((name) => !essential.includes(name))].slice(
    0,
    SPEC_LIMITS.columns,
  );
}

/**
 * A new view starts from the type's existing curation: the fields already
 * flagged `listColumn` are shown, its `defaultSort` applies. Those flags are
 * defaults for a FRESH view, never a limit on what the user may then add.
 */
export function buildDefaultSpec(config: ContentTypeConfig | null): ViewSpec {
  const fields = config?.fields ?? [];
  const columns = withEssentialColumns(
    fields.filter((f) => f.listColumn).map((f) => f.name),
    config,
  );
  const defaultSort = config?.defaultSort;
  return {
    kind: 'table',
    columns,
    filters: [],
    // The config key is `dir`, not `direction`. Reading the wrong one silently
    // forces every type to 'desc' and quietly breaks the ascending configs
    // (milestones sorts by date asc).
    sorts: defaultSort
      ? [{ field: defaultSort.field, dir: defaultSort.dir === 'asc' ? 'asc' : 'desc' }]
      : [{ field: 'updated_at', dir: 'desc' }],
    groupBy: null,
    dateField: null,
    search: '',
  };
}

/**
 * Resolve a spec against a type's real fields, dropping anything unknown.
 *
 * **This is the injection guard.** A spec is user-editable JSON that arrives
 * from the database, and every `field` in it is interpolated into a PostgREST
 * column position. Nothing may reach the query builder without passing through
 * here. It also keeps a spec honest across config changes — a renamed or
 * deleted field silently disappears instead of producing a broken query.
 */
export function normalizeSpec(input: unknown, config: ContentTypeConfig | null): ViewSpec {
  const base = buildDefaultSpec(config);
  if (!input || typeof input !== 'object') return base;
  // Typed as `unknown` on purpose: the input is a jsonb blob from the database
  // or a sessionStorage string. Claiming it is already a Partial<ViewSpec>
  // would be the assumption this function exists to avoid.
  const raw = input as Partial<ViewSpec>;

  const byName = new Map<string, FieldConfig>((config?.fields ?? []).map((f) => [f.name, f]));
  const known = (name: unknown): name is string => typeof name === 'string' && byName.has(name);

  const kind =
    typeof raw.kind === 'string' && VIEW_KINDS.includes(raw.kind as ContentView)
      ? (raw.kind as ContentView)
      : base.kind;

  const columns = Array.isArray(raw.columns)
    ? withEssentialColumns(
        Array.from(new Set(raw.columns.filter(known))).filter(
          (n) => capabilitiesFor(byName.get(n)!).displayable,
        ),
        config,
      )
    : base.columns;

  const filters = Array.isArray(raw.filters)
    ? raw.filters
        .filter((f): f is Filter => !!f && typeof f === 'object' && known((f as Filter).field))
        .filter((f) => capabilitiesFor(byName.get(f.field)!).operators.includes(f.op))
        .slice(0, SPEC_LIMITS.filters)
        .map((f, i) => ({ ...f, id: typeof f.id === 'string' && f.id ? f.id : `f${i}` }))
    : [];

  const sorts = Array.isArray(raw.sorts)
    ? raw.sorts
        .filter((s): s is SortSpec => !!s && typeof s === 'object' && known((s as SortSpec).field))
        .filter((s) => capabilitiesFor(byName.get(s.field)!).sortable)
        .map((s) => ({
          field: s.field,
          dir: s.dir === 'asc' ? ('asc' as const) : ('desc' as const),
        }))
        .slice(0, SPEC_LIMITS.sorts)
    : base.sorts;

  const groupBy =
    known(raw.groupBy) && capabilitiesFor(byName.get(raw.groupBy)!).groupable ? raw.groupBy : null;

  const dateField =
    known(raw.dateField) && capabilitiesFor(byName.get(raw.dateField)!).dateable
      ? raw.dateField
      : null;

  const search = typeof raw.search === 'string' ? raw.search.slice(0, 200) : '';

  return { kind, columns, filters, sorts, groupBy, dateField, search };
}

/**
 * Value equality for the dirty check.
 *
 * NOT `JSON.stringify`: filter ids are generated per session and key order is
 * not guaranteed, so stringify reports a view as dirty the moment it loads.
 */
export function specEquals(a: ViewSpec, b: ViewSpec): boolean {
  if (a.kind !== b.kind || a.groupBy !== b.groupBy || a.dateField !== b.dateField) return false;
  if (a.search !== b.search) return false;
  if (a.columns.length !== b.columns.length) return false;
  if (a.columns.some((c, i) => c !== b.columns[i])) return false;
  if (a.sorts.length !== b.sorts.length) return false;
  if (a.sorts.some((s, i) => s.field !== b.sorts[i].field || s.dir !== b.sorts[i].dir))
    return false;
  if (a.filters.length !== b.filters.length) return false;
  return a.filters.every((f, i) => {
    const g = b.filters[i];
    // Compare the VALUE, never the id.
    return f.field === g.field && f.op === g.op && sameValue(f.value, g.value);
  });
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
    return [...keys].every((k) => ao[k] === bo[k]);
  }
  return false;
}

/**
 * Only the parts of a spec that change what the server returns.
 *
 * `columns` and `kind` are presentational — refetching when someone toggles a
 * column would be a visible regression against today's behaviour.
 */
export function queryShapeOf(spec: ViewSpec): string {
  return JSON.stringify({
    filters: spec.filters.map((f) => [f.field, f.op, f.value ?? null]),
    sorts: spec.sorts.map((s) => [s.field, s.dir]),
    groupBy: spec.groupBy,
    search: spec.search,
  });
}
