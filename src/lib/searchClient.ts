/**
 * Client for the queer-guide-search-proxy v2 worker.
 * Provides personalization (track/feedback), discovery (similar/trending), autocomplete, onboarding.
 *
 * The main /search endpoint is wired via src/hooks/useSearch.tsx.
 * This module exposes the *additional* v2 endpoints that the hook doesn't cover.
 */

import { analyticsAllowed } from '@/lib/analyticsConsent';
import { CONTENT_TYPES } from '@/lib/searchTaxonomy';
import { applySearchPilot, searchAuthHeaders, searchReadFetch } from '@/lib/searchFetch';

const SEARCH_URL = import.meta.env?.VITE_SEARCH_PROXY_URL || 'https://search.queer.guide';

const SESSION_KEY = 'qg_sid';

export function getSessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return '';
  }
}

export interface SearchHit {
  id: string;
  objectID?: string;
  type: string;
  title?: string;
  /** Server-highlighted title (HTML with <em>match</em>). Only set on /autocomplete responses. */
  title_formatted?: string | null;
  name?: string;
  category?: string;
  location?: string;
  city?: string;
  description?: string;
  /** Raw entity image URL (may hotlink-fail). */
  image_url?: string | null;
  /** R2-mirrored optimized copy from image_assets — always reachable. */
  optimized_url?: string | null;
  /** R2-mirrored thumbnail copy from image_assets. */
  thumbnail_url?: string | null;
  [key: string]: unknown;
}

const WRITE_PATHS = new Set(['/track', '/feedback', '/onboarding']);
const PERSONAL_READ_PATHS = new Set(['/recommendations', '/trending']);

async function post<T>(path: string, body: object, signal?: AbortSignal): Promise<T> {
  const writes = WRITE_PATHS.has(path);
  const personal = writes || PERSONAL_READ_PATHS.has(path);
  const auth = personal ? await searchAuthHeaders() : {};
  const request = PERSONAL_READ_PATHS.has(path) ? searchReadFetch : fetch;
  const url = new URL(`${SEARCH_URL}${path}`);
  if (path === '/autocomplete') applySearchPilot(url);
  const res = await request(url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify(body),
    credentials: writes ? 'include' : 'same-origin',
    keepalive: !signal,
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${path} ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as T & { session_verified?: boolean };
  // One-shot migration: once the worker confirms it has a verified signed
  // cookie for this session, drop the legacy localStorage id so future
  // sessions rely on the cookie alone.
  if (data?.session_verified && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      /* private mode */
    }
  }
  return data;
}

export type TrackEvent =
  | 'click'
  | 'view'
  | 'save'
  | 'favorite'
  | 'book'
  | 'attend'
  | 'dismiss'
  | 'search_submit'
  | 'facet_apply'
  | 'zero_results';

/**
 * Fire-and-forget user event — feeds the bias vector for personalization.
 *
 * CONSENT GATE. This writes `user_events` — the same table `useTrackEvent`
 * gates — with a persisted `session_id` and an `entity_id` trail. On this
 * platform that trail runs through venues, events and intimate features, so
 * it is behavioural profiling, not a strictly-necessary cookie.
 *
 * It was ungated until 2026-09-19 while `useTrackEvent` was gated, and the
 * split was invisible because both write the same table: measured on prod,
 * 7,441 ungated `view` rows in 24h against 295 gated `page_view` rows, i.e.
 * 96% of that table arrived past the gate. Two writers, one table, one of
 * them hardened — "the table is gated" was true of the half that was read.
 *
 * `trackSearchUx` delegates here, so this is the single chokepoint for every
 * analytics path. `submitFeedback` is deliberately NOT gated: it is a
 * user-initiated action, not passive telemetry.
 */
export async function trackSearchEvent(
  event: TrackEvent,
  entity: { type: string; id: string },
  metadata: Record<string, unknown> = {},
  userId?: string | null,
): Promise<void> {
  if (!analyticsAllowed()) return;
  try {
    await post('/track', {
      user_id: userId ?? null,
      session_id: getSessionId(),
      event_type: event,
      entity_type: entity.type,
      entity_id: entity.id,
      metadata,
    });
  } catch {
    /* best-effort */
  }
}

/**
 * Fire a UX telemetry event for the searchbar — search_submit, facet_apply,
 * zero_results. Uses a synthetic entity ("search:query") so the existing
 * /track schema can store it without changes.
 */
export async function trackSearchUx(
  event: Extract<TrackEvent, 'search_submit' | 'facet_apply' | 'zero_results'>,
  metadata: Record<string, unknown>,
  userId?: string | null,
): Promise<void> {
  await trackSearchEvent(
    event,
    { type: 'search', id: String(metadata.query ?? '') },
    metadata,
    userId,
  );
}

/** Thumbs up/down on a result — stored as save/dismiss to feed bias. */
export async function submitFeedback(
  entity: { type: string; id: string },
  vote: 'up' | 'down',
  query?: string,
  userId?: string | null,
): Promise<void> {
  await post('/feedback', {
    user_id: userId ?? null,
    session_id: getSessionId(),
    entity_type: entity.type,
    entity_id: entity.id,
    vote,
    query,
  });
}

/**
 * "More like this" — semantic neighbors of a given entity.
 *
 * `contentTypes` restricts the result set to specific entity types — pass
 * `['personality']` from a personality detail page to keep articles and
 * other cross-type hits out of the related rail.
 */
export async function fetchSimilar(
  entity: { type: string; id: string },
  limit = 10,
  contentTypes?: string[],
): Promise<SearchHit[]> {
  const data = await post<{ results: SearchHit[] }>('/similar', {
    entity_type: entity.type,
    entity_id: entity.id,
    limit,
    ...(contentTypes && contentTypes.length > 0 ? { content_types: contentTypes } : {}),
  });
  return data.results ?? [];
}

/** Trending entities by 7d weighted popularity (clicks + saves). */
export interface TrendingHit {
  entity_type: string;
  entity_id: string;
  score: number;
  title?: string;
  city?: string;
  country?: string;
  slug?: string;
  image_url?: string | null;
  optimized_url?: string | null;
  thumbnail_url?: string | null;
  start_date?: string;
  end_date?: string;
}

export async function fetchTrending(
  types: string[] = ['venue', 'event'],
  city?: string,
  limit = 10,
  userId?: string | null,
): Promise<TrendingHit[]> {
  const data = await post<{ trending: TrendingHit[] }>('/trending', {
    types,
    city,
    limit,
    user_id: userId ?? null,
    session_id: getSessionId(),
  });
  return data.trending ?? [];
}

/**
 * Personalized, popularity-aware discovery feed for the zero-query search panel
 * (get_recommendations RPC via the worker /recommendations endpoint). Blends
 * popularity + the user's tracked-engagement bias + featured/quality/geo/freshness.
 * Returns raw worker rows (objectID/type/…); callers normalize to SearchHit.
 */
export async function fetchRecommendations(
  opts: {
    types?: string[];
    city?: string;
    lat?: number;
    lng?: number;
    radius?: number;
    excludeIds?: string[];
    limit?: number;
    userId?: string | null;
  } = {},
): Promise<SearchHit[]> {
  const data = await post<{ recommendations: SearchHit[] }>('/recommendations', {
    types: opts.types,
    city: opts.city,
    lat: opts.lat,
    lng: opts.lng,
    radius: opts.radius,
    exclude_ids: opts.excludeIds,
    limit: opts.limit ?? 12,
    user_id: opts.userId ?? null,
    session_id: getSessionId(),
  });
  return data.recommendations ?? [];
}

/** Fast lexical autocomplete — typo-tolerant prefix + trigram match (search_autocomplete RPC). */
export async function fetchAutocomplete(
  query: string,
  types?: string[],
  limit = 6,
  signal?: AbortSignal,
): Promise<SearchHit[]> {
  if (!query?.trim()) return [];
  const deadline = AbortSignal.timeout(5_000);
  const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const data = await post<{ suggestions: SearchHit[] }>(
    '/autocomplete',
    {
      query,
      // UI scopes historically use index keys (e.g. cities), whereas this
      // endpoint validates canonical entity types (city). Preserve unknown keys
      // so the worker still rejects invalid filters instead of widening them.
      types: types?.map(
        (type) => CONTENT_TYPES.find(({ indexKey }) => indexKey === type)?.id ?? type,
      ),
      limit,
    },
    requestSignal,
  );
  return data.suggestions ?? [];
}
