/**
 * Postgres search backend — the only search backend (Meilisearch was
 * decommissioned 2026-06).
 *
 * Calls the `search_hybrid` + `search_facets` RPCs (see
 * supabase/migrations/20260531155744_search_hybrid_and_facets_rpcs.sql) via the
 * existing PostgREST path. `search_hybrid` already fuses keyword (FTS+trigram)
 * and vector (pgvector) legs with RRF *in SQL* and applies trust/liveness/
 * geo/imminence boosts — so on the PG path it replaces BOTH the Meili call and
 * the `personalized_semantic_search` call. The Worker still layers
 * `personalizedRank` + the optional reranker on top.
 *
 * The Worker passes an already-blended query vector (query ⊕ bias), matching
 * today's architecture where the bias blend is computed Worker-side.
 */

import type { Env } from "./index";
import { withBudget } from "./util";

// Production search measured 5–8s on 2026-12-14. Leave room for cold RPCs
// within the release probe's 10s search and 5s autocomplete deadlines.
const RPC_TIMEOUT_MS = 9000;
const AUTOCOMPLETE_RPC_TIMEOUT_MS = 4000;

export interface PgSearchArgs {
	query: string;
	queryVec?: number[] | null;
	/** Postgres entity types, e.g. ["venue","event"]. null = all indexed types. */
	contentTypes?: string[] | null;
	filters?: {
		city?: string;
		country?: string;
		categories?: string[];
		cluster_ids?: string[];
		is_featured?: boolean;
		is_free?: boolean;
		target_groups?: string[];
		tags?: string[];
	};
	lat?: number | null;
	lng?: number | null;
	radiusKm?: number | null;
	/** Date window (ISO 8601) — narrows dated entities (events/news). */
	dateFrom?: string | null;
	dateTo?: string | null;
	/** Price window — narrows priced entities (marketplace/events). */
	priceMin?: number | null;
	priceMax?: number | null;
	/** Server-side sort mode (p_sort); undefined/relevance = score order. */
	sort?: string | null;
	/**
	 * When true, include safety-gated (high-risk-country) entities in the results.
	 * Set only after the Worker has verified the caller's Supabase JWT. Passed to
	 * the RPCs as p_filters.include_gated; default/false keeps gated content hidden.
	 */
	includeGated?: boolean;
	hitsPerPage: number;
	page: number;
}

export interface PgSearchResult {
	hits: Array<Record<string, unknown>>;
	facetDistribution: Record<string, Record<string, number>>;
	estimatedTotalHits: number;
	tookMs: number;
	/** Wall time of each database RPC, excluding time waiting to start. */
	hybridMs: number;
	facetsMs: number;
	/** True when the facet RPC missed its grace window and facetDistribution is {}. */
	facetsPending: boolean;
}

export interface PgSearchOptions {
	/**
	 * How long to wait for search_facets AFTER search_hybrid has answered. Unset =
	 * wait for both, as before. On a miss facetDistribution is {} and
	 * facetsPending is true; the still-running facet promise goes to onFacetsLate
	 * so the caller can keep it alive (ctx.waitUntil) and cache its answer.
	 */
	facetsGraceMs?: number;
	onFacetsLate?: (facets: Promise<Record<string, Record<string, number>>>) => void;
	/** Facets-only call: skip search_hybrid entirely. */
	skipHits?: boolean;
	/**
	 * Hits-only call: skip search_facets entirely (facetDistribution is {}).
	 * The grouped overview runs one search_hybrid per type and takes each
	 * section's count from that call's own `total`, so N facet RPCs would be
	 * pure cost.
	 */
	skipFacets?: boolean;
}

function vecLiteral(v?: number[] | null): string | null {
	return v && v.length ? `[${v.join(",")}]` : null;
}

async function callRpc<T>(env: Env, fn: string, args: Record<string, unknown>, timeoutMs = RPC_TIMEOUT_MS): Promise<T> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort("pg-rpc-timeout"), timeoutMs);
	try {
		const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
			method: "POST",
			headers: {
				apikey: env.SUPABASE_SERVICE_KEY,
				authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(args),
			signal: controller.signal,
		});
		if (!res.ok) throw new Error(`pg rpc ${fn} ${res.status}: ${await res.text()}`);
		return (await res.json()) as T;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The city a search should be restricted to, from `search_detect_city`
 * (migration 99991797505761): a city title that ends the query or follows
 * "in", with >= 10 venues and some other word left over. NULL otherwise.
 * Deterministic and LLM-free, so it fires on the first search of a query.
 * Fail-open: any error or a slow answer means "no city", never a failed search.
 */
export async function pgDetectCity(env: Env, query: string, timeoutMs = 1500): Promise<string | null> {
	try {
		const city = await callRpc<string | null>(env, "search_detect_city", { p_query: query }, timeoutMs);
		return typeof city === "string" && city.trim() ? city : null;
	} catch {
		return null;
	}
}

/**
 * Maps a `search_hybrid` JSON hit into the same shape the Worker's Meili
 * mapHit() emits, so the downstream fuse/rank/response code is backend-agnostic.
 * Notably sets `_fused` = the SQL ranking score (personalizedRank adds boosts on
 * top of `_fused`).
 */
export function mapHit(h: Record<string, unknown>): Record<string, unknown> {
	const geo = h._geoloc as { lat: number; lng: number } | null | undefined;
	const score = typeof h._rankingScore === "number" ? h._rankingScore : 0;
	return {
		id: h.objectID as string | undefined,
		objectID: h.objectID as string | undefined,
		type: h.type as string | undefined,
		content_type: h.type as string | undefined,
		title: h.title as string | undefined,
		name: h.title as string | undefined,
		description: h.description as string | undefined,
		category: h.category as string | undefined,
		city: h.city as string | undefined,
		country: h.country as string | undefined,
		_geoloc: geo ? { lat: geo.lat, lng: geo.lng } : undefined,
		image_url: (h.imageUrl as string) ?? null,
		optimized_url: (h.optimizedUrl as string) ?? null,
		thumbnail_url: (h.thumbnailUrl as string) ?? null,
		slug: h.slug as string | undefined,
		start_date: h.start_date as number | string | undefined,
		end_date: h.end_date as number | string | undefined,
		is_free: h.is_free as boolean | undefined,
		price_min: h.price_min as number | undefined,
		price_max: h.price_max as number | undefined,
		featured: Boolean(h.featured),
		tags: Array.isArray(h.tags) ? (h.tags as string[]) : [],
		trust_score: h.trust_score as number | undefined,
		liveness_status: h.liveness_status as string | undefined,
		_distance_m: h._distance_m as number | undefined,
		...(h._highlight ? { _highlight: h._highlight } : {}),
		_rankingScore: score,
		_fused: score,
		_source: "pg",
	};
}

/**
 * search_hybrid's arguments for a search. Shared by pgHybridSearch and
 * pgHybridSearchByType so a batched section is searched with exactly the
 * arguments its own call would have used.
 */
function buildHybridArgs(args: PgSearchArgs) {
	const pFilters: Record<string, unknown> = {};
	if (args.filters?.city) pFilters.city = args.filters.city;
	if (args.filters?.country) pFilters.country = args.filters.country;
	if (args.filters?.categories?.length) pFilters.categories = args.filters.categories;
	if (args.filters?.cluster_ids?.length) pFilters.cluster_ids = args.filters.cluster_ids;
	if (typeof args.filters?.is_featured === "boolean") pFilters.is_featured = args.filters.is_featured;
	if (typeof args.filters?.is_free === "boolean") pFilters.is_free = args.filters.is_free;
	if (args.filters?.target_groups && args.filters.target_groups.length) pFilters.target_groups = args.filters.target_groups;
	if (args.filters?.tags && args.filters.tags.length) pFilters.tags = args.filters.tags;
	// Safety layer: only verified-authenticated callers see gated content. The
	// same pFilters object is passed to both search_hybrid and search_facets.
	if (args.includeGated) pFilters.include_gated = true;

	const pContentTypes = args.contentTypes && args.contentTypes.length ? args.contentTypes : null;
	const offset = Math.max(0, args.page) * args.hitsPerPage;

	const hybridArgs = {
		p_query: args.query,
		p_query_vec: vecLiteral(args.queryVec),
		p_content_types: pContentTypes,
		p_filters: pFilters,
		p_lat: args.lat ?? null,
		p_lng: args.lng ?? null,
		p_radius_km: args.radiusKm ?? null,
		p_limit: args.hitsPerPage,
		p_offset: offset,
		p_date_from: args.dateFrom ?? null,
		p_date_to: args.dateTo ?? null,
		p_price_min: args.priceMin ?? null,
		p_price_max: args.priceMax ?? null,
		p_sort: args.sort && args.sort !== "relevance" ? args.sort : null,
	};
	return { pFilters, pContentTypes, hybridArgs };
}

export async function pgHybridSearch(
	env: Env,
	args: PgSearchArgs,
	timeoutMs = RPC_TIMEOUT_MS,
	opts: PgSearchOptions = {},
): Promise<PgSearchResult> {
	const started = Date.now();
	const { pFilters, pContentTypes, hybridArgs } = buildHybridArgs(args);
	// p_query_vec matters: without it search_facets counted only the keyword leg
	// while search_hybrid's `total` counts keyword UNION vnn, so the facet block
	// described a strictly smaller set than the result count above it (measured on
	// prod: q="fentanyl test strips" -> totalHits 45, facets summed to 26). The RPC
	// applies the same top-200 vnn UNION; the extra HNSW probe measured +1-2 ms.
	// `pFilters` is deliberately the SAME object as search_hybrid's so include_gated
	// stays in lockstep — search_facets honoured no gating at all until
	// 20260829041548 and handed anon a per-category breakdown of gated venues.
	const facetArgs = {
		p_query: args.query,
		p_query_vec: vecLiteral(args.queryVec),
		p_content_types: pContentTypes,
		p_filters: pFilters,
		p_lat: args.lat ?? null,
		p_lng: args.lng ?? null,
		p_radius_km: args.radiusKm ?? null,
	};

	let hybridMs = 0;
	let facetsMs = 0;
	const loadFacets = () => {
		const facetStarted = Date.now();
		return opts.skipFacets
			? Promise.resolve({} as Record<string, Record<string, number>>)
			: callRpc<Record<string, Record<string, number>>>(env, "search_facets", facetArgs, timeoutMs)
					.catch(() => ({}) as Record<string, Record<string, number>>)
					.finally(() => (facetsMs = Date.now() - facetStarted));
	};
	// Cold hit and facet queries compete for the same HNSW/FTS pages.
	// Budgeted reads load hits first; facet-only callers still start immediately.
	let facetsP = opts.facetsGraceMs === undefined || opts.skipHits ? loadFacets() : undefined;
	const hybrid = opts.skipHits
		? null
		: await callRpc<{ total?: number; hits?: Array<Record<string, unknown>>; filterContract?: number }>(
				env,
				"search_hybrid",
				hybridArgs,
				timeoutMs,
			).finally(() => (hybridMs = Date.now() - started));

	if (!opts.skipHits && (pFilters.categories || pFilters.cluster_ids) && hybrid?.filterContract !== 2) {
		throw new Error("Search filter contract is unavailable");
	}

	// Facets describe the result set; they must not hold up the results. Wait a
	// short grace after the hits, then answer without them (the caller fetches
	// them separately) rather than make every first-time search pay the slower
	// RPC — measured on prod 2026-11-05, search_facets finished ~0.2s after
	// search_hybrid on every cold query.
	facetsP ??= loadFacets();
	let facets: Record<string, Record<string, number>> = {};
	let facetsPending = false;
	if (opts.facetsGraceMs === undefined || opts.skipHits) {
		facets = await facetsP;
	} else {
		const settled = await withBudget(
			facetsP.then((f) => ({ f })),
			opts.facetsGraceMs,
		);
		if (settled) facets = settled.f;
		else {
			facetsPending = true;
			opts.onFacetsLate?.(facetsP);
		}
	}

	const hits = (hybrid?.hits ?? []).map(mapHit);
	return {
		hits,
		facetDistribution: facets ?? {},
		estimatedTotalHits: hybrid?.total ?? hits.length,
		tookMs: Date.now() - started,
		hybridMs,
		facetsMs,
		facetsPending,
	};
}

/**
 * One search_hybrid result per content type, in a single RPC
 * (search_hybrid_by_type, migration 99991795793395). Each entry is exactly what
 * pgHybridSearch would return for `{ ...args, contentTypes: [type] }` with
 * facets skipped. Used by the grouped overview for the small types, which cost
 * ~10-50 ms each in the database but ~150 ms each as separate requests.
 *
 * Rejects when the RPC fails, so the caller can fall back to separate calls.
 */
export async function pgHybridSearchByType(
	env: Env,
	args: PgSearchArgs,
	types: string[],
	timeoutMs = RPC_TIMEOUT_MS,
): Promise<Map<string, PgSearchResult>> {
	const started = Date.now();
	const { pFilters, hybridArgs } = buildHybridArgs({ ...args, contentTypes: [] });
	const rest: Record<string, unknown> = { ...hybridArgs };
	delete rest.p_content_types;
	const res = await callRpc<
		Record<string, { total?: number; hits?: Array<Record<string, unknown>>; filterContract?: number }>
	>(env, "search_hybrid_by_type", { p_types: types, ...rest }, timeoutMs);
	const hybridMs = Date.now() - started;
	const out = new Map<string, PgSearchResult>();
	for (const type of types) {
		const r = res?.[type];
		if (!r) continue;
		if ((pFilters.categories || pFilters.cluster_ids) && r.filterContract !== 2) {
			throw new Error("Search filter contract is unavailable");
		}
		const hits = (r.hits ?? []).map(mapHit);
		out.set(type, {
			hits,
			facetDistribution: {},
			estimatedTotalHits: r.total ?? hits.length,
			tookMs: hybridMs,
			hybridMs,
			facetsMs: 0,
			facetsPending: false,
		});
	}
	return out;
}

/** A typeahead suggestion in the same shape the Worker's /autocomplete emits. */
export interface PgSuggestion {
	id?: string;
	type?: string;
	title?: string;
	/** No Meili highlight payload on the PG path; the client falls back to its
	 *  own substring highlight when this is null. */
	title_formatted: string | null;
	city?: string;
	country?: string;
	slug?: string;
	image_url?: string | null;
	optimized_url?: string | null;
	thumbnail_url?: string | null;
}

/**
 * Postgres-native autocomplete via the `search_autocomplete` RPC (prefix-first
 * with a trigram fuzzy fallback for typo tolerance; filters dead/cancelled/
 * closed entities and past events). Replaces the Meili multi-search on the PG
 * backend. `contentTypes` are Postgres entity types (e.g. ["venue","event"]);
 * null searches all indexed types.
 */
export async function pgAutocomplete(
	env: Env,
	prefix: string,
	contentTypes: string[] | null,
	limit: number,
	includeGated = false,
): Promise<PgSuggestion[]> {
	const rows = await callRpc<Array<Record<string, unknown>>>(env, "search_autocomplete", {
		p_prefix: prefix,
		p_content_types: contentTypes && contentTypes.length ? contentTypes : null,
		p_limit: limit,
		p_include_gated: includeGated,
	}, AUTOCOMPLETE_RPC_TIMEOUT_MS);
	return (rows ?? []).map((r) => ({
		id: r.objectID as string | undefined,
		type: r.type as string | undefined,
		title: r.title as string | undefined,
		title_formatted: null,
		city: r.city as string | undefined,
		country: r.country as string | undefined,
		slug: r.slug as string | undefined,
		image_url: (r.imageUrl as string) ?? null,
		optimized_url: (r.optimizedUrl as string) ?? null,
		thumbnail_url: (r.thumbnailUrl as string) ?? null,
	}));
}
