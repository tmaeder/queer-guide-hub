/**
 * The /tags URL contract.
 *
 * One place decides what a param means, what its default is, and what a stale
 * or malformed value collapses to. The page this replaces spread that across a
 * canonicalisation effect, six inline `searchParams.get(...) ?? default` reads
 * and six setters that each had to remember to omit its own default.
 *
 * Two structural changes from the old contract:
 *
 * - **The category lives in the path**, not the query. `?cat=<name>`,
 *   `?category=<name>` and `/tags/c/<slug>` were three spellings of the same
 *   filter, reconciled by a 40-line effect that also flipped a view mode. The
 *   two query forms are now legacy inputs that resolve to a redirect.
 * - **The graph is a view**, not component state. It was unshareable and Back
 *   could not leave it.
 *
 * Defaults are omitted from the URL on write AND stripped on read, so a shared
 * link like `/tags?sort=usage&dir=desc&view=grid&usage=all&hasImage=0`
 * collapses to `/tags`.
 */

import { cleanTitle } from '@/utils/htmlDecode';

export const TAG_VIEWS = ['grid', 'list', 'chips', 'graph'] as const;
export type TagView = (typeof TAG_VIEWS)[number];

/** Names kept verbatim from the old contract — the e2e suite asserts them. */
export const TAG_SORTS = ['usage', 'alphabetical', 'recent'] as const;
export type TagSort = (typeof TAG_SORTS)[number];

export const TAG_USAGE_FILTERS = ['all', 'used', 'unused'] as const;
export type TagUsageFilter = (typeof TAG_USAGE_FILTERS)[number];

/** Kind axis (2026-08-29 recategorization program). `concept` is the
 *  dictionary; `descriptor` is what content is tagged with. kind=person and
 *  kind=place are never shown on the public index at all, so neither is a
 *  filter value: a place tag's own page 301s to its /city or /country page
 *  (src/lib/placeTagRedirects.ts), so listing them only showed cards that
 *  bounce. A stale `?kind=place` falls back to the default. */
export const TAG_KIND_FILTERS = ['all', 'concept', 'descriptor'] as const;
export type TagKindFilter = (typeof TAG_KIND_FILTERS)[number];

/** entity_kind values each filter admits. Legacy kinds map into the axis
 *  (practice/aesthetic are concepts; venue_feature/audience/attribute are
 *  descriptors); a NULL entity_kind reads as concept, the default. */
export const KIND_FILTER_MATCHES: Record<Exclude<TagKindFilter, 'all'>, ReadonlySet<string>> = {
  concept: new Set(['concept', 'practice', 'aesthetic']),
  descriptor: new Set(['descriptor', 'venue_feature', 'audience', 'attribute']),
};

/** `#` collects every term whose first character is not A–Z (digits, symbols,
 *  and any non-Latin script — the glossary has entries in several). */
export const LETTER_OTHER = '#';
export const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', LETTER_OTHER] as const;

export interface TagsIndexState {
  q: string;
  view: TagView;
  sort: TagSort;
  dir: 'asc' | 'desc';
  letter: string | null;
  usage: TagUsageFilter;
  kind: TagKindFilter;
  /** Opt in to 18+ terms. Absent means safe mode's verdict stands. */
  adult: boolean;
}

export const DEFAULT_TAGS_STATE: TagsIndexState = {
  q: '',
  view: 'grid',
  sort: 'usage',
  dir: 'desc',
  letter: null,
  usage: 'all',
  kind: 'all',
  adult: false,
};

/** The search RPC is a network call per keystroke; below this the instant
 *  client-side filter is both faster and better (a 1-char trigram match is
 *  noise anyway). */
export const MIN_SERVER_QUERY = 2;

function oneOf<T extends string>(options: readonly T[], raw: string | null, fallback: T): T {
  return options.includes(raw as T) ? (raw as T) : fallback;
}

export interface ParsedTagsParams {
  state: TagsIndexState;
  /** The URL carried a key at its default, or an unrecognised enum value. The
   *  caller rewrites with `replace: true` so the address bar stays clean. */
  changed: boolean;
  /** A legacy param that is now expressed as a route. */
  redirectTo?: string;
}

/**
 * @param resolveCategorySlug maps a legacy `?cat=`/`?category=` value (which
 *   may be a category NAME or a slug) to a slug. Returns null while the
 *   category tree is still loading, in which case the legacy param is left
 *   alone and re-examined on the next render rather than silently dropped.
 */
export function parseTagsParams(
  searchParams: URLSearchParams,
  resolveCategorySlug?: (value: string) => string | null,
  defaultView: TagView = DEFAULT_TAGS_STATE.view,
): ParsedTagsParams {
  const state: TagsIndexState = {
    q: (searchParams.get('q') ?? '').slice(0, 100),
    view: oneOf(TAG_VIEWS, searchParams.get('view'), defaultView),
    sort: oneOf(TAG_SORTS, searchParams.get('sort'), DEFAULT_TAGS_STATE.sort),
    dir: searchParams.get('dir') === 'asc' ? 'asc' : 'desc',
    letter: normalizeLetter(searchParams.get('letter')),
    usage: oneOf(TAG_USAGE_FILTERS, searchParams.get('usage'), DEFAULT_TAGS_STATE.usage),
    kind: oneOf(TAG_KIND_FILTERS, searchParams.get('kind'), DEFAULT_TAGS_STATE.kind),
    adult: searchParams.get('adult') === '1',
  };

  // ── Legacy forms ────────────────────────────────────────────────────────
  // `?profession=X` used to force a tag-NAME search for the profession string,
  // which searches the wrong noun entirely. /personalities has a real
  // profession facet.
  const profession = searchParams.get('profession');
  if (profession?.trim()) {
    return {
      state,
      changed: false,
      redirectTo: `/personalities?profession=${encodeURIComponent(profession.trim())}`,
    };
  }

  const legacyCategory = searchParams.get('cat') ?? searchParams.get('category');
  if (legacyCategory?.trim() && legacyCategory !== 'all') {
    const slug = resolveCategorySlug?.(decodeURIComponent(legacyCategory.trim()));
    if (slug) {
      const rest = serializeTagsParams(state, defaultView);
      const qs = rest.toString();
      return { state, changed: false, redirectTo: `/tags/c/${slug}${qs ? `?${qs}` : ''}` };
    }
    // Tree not loaded yet (or an unknown category). Hold the param so a later
    // render can still resolve it; do not report `changed`, which would strip
    // it before it was ever read.
    return { state, changed: false };
  }

  // ── Canonicalisation ────────────────────────────────────────────────────
  const canonical = serializeTagsParams(state, defaultView);
  // Compare against the input restricted to keys we own, so unrelated params
  // (analytics, campaign tags) are neither counted as drift nor destroyed.
  const owned = new URLSearchParams();
  for (const key of OWNED_KEYS) {
    const v = searchParams.get(key);
    if (v !== null) owned.set(key, v);
  }
  // `hasImage` is the retired "Illustrated" filter (photography left the
  // glossary with the 2026-08-28 TagPlate change). Reporting `changed` makes
  // the caller rewrite the URL, which strips the dead key from shared links.
  const changed =
    owned.toString() !== canonical.toString() || searchParams.get('hasImage') !== null;

  return { state, changed };
}

const OWNED_KEYS = ['q', 'view', 'sort', 'dir', 'letter', 'usage', 'kind', 'adult'] as const;

export function serializeTagsParams(
  state: TagsIndexState,
  defaultView: TagView = DEFAULT_TAGS_STATE.view,
): URLSearchParams {
  const p = new URLSearchParams();
  if (state.q.trim()) p.set('q', state.q);
  if (state.view !== defaultView) p.set('view', state.view);
  if (state.sort !== DEFAULT_TAGS_STATE.sort) p.set('sort', state.sort);
  if (state.dir === 'asc') p.set('dir', 'asc');
  if (state.letter) p.set('letter', state.letter);
  if (state.usage !== DEFAULT_TAGS_STATE.usage) p.set('usage', state.usage);
  if (state.kind !== DEFAULT_TAGS_STATE.kind) p.set('kind', state.kind);
  if (state.adult) p.set('adult', '1');
  return p;
}

/** Merge the owned keys into an existing query string, preserving anything the
 *  page does not own. */
export function applyTagsParams(
  previous: URLSearchParams,
  state: TagsIndexState,
  defaultView: TagView = DEFAULT_TAGS_STATE.view,
): URLSearchParams {
  const next = new URLSearchParams(previous);
  for (const key of OWNED_KEYS) next.delete(key);
  // These only ever exist to be redirected away from; carrying them forward
  // would re-trigger the redirect on every subsequent interaction.
  next.delete('cat');
  next.delete('category');
  next.delete('profession');
  // Retired "Illustrated" filter — see the note in parseTagsParams.
  next.delete('hasImage');
  for (const [k, v] of serializeTagsParams(state, defaultView)) next.append(k, v);
  return next;
}

export function normalizeLetter(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.toUpperCase();
  return (ALPHABET as readonly string[]).includes(v) ? v : null;
}

/** Which letter section a term files under. */
export function letterFor(name: string): string {
  const first = name.trim().charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : LETTER_OTHER;
}

/** The fields the preview and the definition tier read. */
export interface TagPreviewSubject {
  description?: string | null;
  short_description?: string | null;
  entity_kind?: string | null;
}

/**
 * The blurb the index shows for a term — and the SINGLE source for whether a
 * term has a definition at all.
 *
 * Product attributes can carry encyclopedia imports for a different sense of
 * their name ("M" the letter, "3XL" the TV channel). Show a curated short
 * description when present; generic imported prose is not a label definition.
 *
 * This lives here, next to `compareTagsBy`, because the card and the sort MUST
 * agree. If the comparator re-implemented the rule, a card would render a blurb
 * the sort believes does not exist (or the reverse), and the definition tier
 * below would silently rank on a different fact than the reader sees.
 */
export function tagPreviewText(tag: TagPreviewSubject): string {
  const fallback = tag.entity_kind === 'attribute' ? '' : tag.description;
  return cleanTitle(tag.short_description || fallback || '');
}

/** A term the reader can actually learn something from. */
export function tagHasDefinition(tag: TagPreviewSubject): boolean {
  return tagPreviewText(tag).trim().length > 0;
}

/** The fields a sort reads. The page's richer entry type carries the rest. */
export interface TagSortSubject extends TagPreviewSubject {
  name: string;
  created_at?: string | null;
}

/**
 * Every branch computes its DESCENDING comparison — most used, most recent,
 * Z→A — and `asc` negates that once, at the end.
 *
 * The negation is deliberately in one place rather than folded into each
 * branch. Until 2026-09-05 `usage` and `recent` each multiplied an already-
 * descending `(b - a)` by `dir === 'asc' ? 1 : -1`, so both ran BACKWARDS while
 * `alphabetical` (which handled direction separately, and correctly) did not.
 * Since the default state is `sort: 'usage', dir: 'desc'`, the glossary index
 * opened on the least-used terms.
 *
 * `usage` additionally ranks terms WITH a definition ahead of terms without
 * one. Usage counts how often something was tagged, which is a property of the
 * ingest corpus and not of the entry: locale codes and filter facets scraped
 * onto thousands of rows outscore most of the real vocabulary, so the default
 * view led on terms that render a name and nothing else. The tier sits OUTSIDE
 * the `asc` negation on purpose — "least used first" is a direction, "show me
 * the blank entries first" is not — and applies to `usage` ONLY: inside
 * `alphabetical` it would break the A–Z letter rail, which must stay a pure
 * alphabetical ordering.
 */
export function compareTagsBy(
  sort: TagSort,
  dir: 'asc' | 'desc',
  usageCounts: Record<string, number>,
): (a: TagSortSubject, b: TagSortSubject) => number {
  const descending = (a: TagSortSubject, b: TagSortSubject): number => {
    switch (sort) {
      case 'usage':
        return (usageCounts[b.name] || 0) - (usageCounts[a.name] || 0);
      case 'recent':
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
      default:
        return b.name.localeCompare(a.name);
    }
  };
  const directional =
    dir === 'asc' ? (a: TagSortSubject, b: TagSortSubject) => -descending(a, b) : descending;
  if (sort !== 'usage') return directional;
  return (a, b) =>
    (tagHasDefinition(b) ? 1 : 0) - (tagHasDefinition(a) ? 1 : 0) || directional(a, b);
}

export function hasActiveFilters(state: TagsIndexState): boolean {
  return (
    !!state.q.trim() ||
    state.letter !== null ||
    state.usage !== DEFAULT_TAGS_STATE.usage ||
    state.kind !== DEFAULT_TAGS_STATE.kind ||
    state.sort !== DEFAULT_TAGS_STATE.sort ||
    state.dir !== DEFAULT_TAGS_STATE.dir
  );
}
