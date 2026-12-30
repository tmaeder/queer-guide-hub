import { algoliaAutocomplete, algoliaSearch, pilotKey } from "./algolia";
import { supportsPilotFilters } from "./pilotSearch";
import { directoryScopeRequiresLiveRead } from "./directorySearch";
import { FACET_QUERY_FIELDS, typesenseAutocomplete, typesenseConversation, typesenseFacetQuery, typesenseHybrid, typesenseSearch, typesenseSimilar, typesenseTarget } from "./typesense";
import { syncTypesense } from "./typesenseSync";
import { syncTypesenseSemantic } from "./typesenseSemanticSync";
import { supportsStructuredFilters } from "./typesenseStructured";
/**
 * queer-guide-search-proxy v2
 * Personalized, multilingual hybrid search.
 *
 * Endpoints:
 *   POST /search      - hybrid search w/ personalization + rerank
 *   POST /track       - record user event (click/save/book/dismiss)
 *   POST /onboarding  - persist minimal prefs at signup
 *   POST /similar     - "more like this" via vector
 *   GET  /health
 */

import { personalizedRank, prioritizeQueryMatches } from "./rank";
import { embed, rerank, DEFAULT_EMBED_MODEL, type EmbedTimings } from "./ai";
import { rewriteQuery, type RewrittenQuery } from "./rewrite";
import { Toucan } from "toucan-js";
import { publicApi } from "./publicApi";

function sentry(env: Env, request: Request, ctx: ExecutionContext): Toucan | null {
	if (!env.SENTRY_DSN) return null;
	return new Toucan({
		dsn: env.SENTRY_DSN,
		context: ctx,
		request,
		release: env.SENTRY_RELEASE,
		environment: env.SENTRY_ENV || "production",
		tracesSampleRate: 0.1,
	});
}
import { getBiasVector, getUserSignal, trackEvent, popularEntities, getRecommendations, relatedEntities } from "./supabase";
import { handleGo, handleGoRegistry } from "./affiliate";
import { loadActiveSynonyms, expandWithPgSynonyms } from "./pgSynonyms";
import { expandTagsWithNarrower } from "./pgTagHierarchy";
import { INDEX_MAP, ALL_INDEXES } from "./entityIndex";
import {
	pgHybridSearch,
	pgHybridSearchByType,
	pgAutocomplete,
	pgDetectCity,
	type PgSearchArgs,
	type PgSearchOptions,
	type PgSearchResult,
} from "./pgSearch";
import {
	BATCHED_GROUP_TYPES,
	GROUP_TYPES,
	DEFAULT_PER_TYPE,
	MAX_PER_TYPE,
	orderGroups,
	type SearchGroup,
	mixedTypeOrder,
} from "./grouping";
import { authenticatedUserId, isAuthenticatedRequest } from "./jwt";
import { cityFilterApplies, tokenize } from "./queryPrep";
import { resolveSession, verifiedSessionId } from "./sessionCookie";
import { syntheticTrafficReason } from "./syntheticTraffic";
import { getCorsHeaders, getCorsHeadersOriginLocked, json, errorResponse, sha256, withBudget } from "./util";
import {
	parseJsonBody,
	rejectUnknown,
	validString,
	validInt,
	validFilters,
	validEntityType,
	validEntityTypeArray,
	validTrackEvent,
	validUuid,
	validMetadata,
	validGroupBy,
	sanitiseStoredString,
	MAX_HITS_PER_PAGE,
	MAX_PAGE,
	MIN_QUERY_LEN,
	MAX_QUERY_LEN,
	type ValidatedFilters,
} from "./validation";
import { timingSafeEqual } from "../../_shared/timing-safe";
import { quotaHeaders } from "./quota";

export interface Env {
	TYPESENSE_NAS?: Fetcher;
	TYPESENSE_PILOT?: string;
	TYPESENSE_PUBLIC_KEY?: string;
	TYPESENSE_SYNC_KEY?: string;
	TYPESENSE_RANKING_MODE?: string;
	TYPESENSE_STRUCTURED_SEARCH?: string;
	TYPESENSE_SEMANTIC_KEY?: string;
	TYPESENSE_VECTOR_SYNC_KEY?: string;
	TYPESENSE_CONVERSATION_MODEL?: string;
	/** Search-only key for verified members; the index must hold gated rows (TYPESENSE_GATED_FIELD=1). */
	TYPESENSE_MEMBER_KEY?: string;
	/** "1" once the public collection declares safety_gated and holds gated rows. */
	TYPESENSE_GATED_FIELD?: string;
	ALGOLIA_PILOT?: string; // JSON secret with a search-only key and expiration.
	AI: Ai;
	SUPABASE_URL: string;
	SUPABASE_SERVICE_KEY: string; // service role for RPC
	AI_GATEWAY_ACCOUNT_ID: string;
	AI_GATEWAY_NAME: string;
	ALLOWED_ORIGINS: string;
	EMBED_CACHE: KVNamespace;
	EMBED_MODEL?: string;
	/** ms before a second, hedged embedding call is sent; "0" disables. */
	EMBED_HEDGE_MS?: string;
	ENABLE_RERANKER?: string; // "1" to enable
	SESSION_CACHE: KVNamespace; // per-session recent views for decay
	/** Awin publisher id — enables awinWrap for known-MID merchants (/go?l= mode). */
	AWIN_AFFILIATE_ID?: string;
	/** Amazon Associates tag appended to amazon.* destinations. */
	AMAZON_ASSOCIATES_TAG?: string;
	/** JSON map of merchant_domain → Awin MID, e.g. {"etsy.com":"12345"}. */
	AWIN_MERCHANT_MIDS?: string;
	ADMIN_TOKEN?: string;
	SENTRY_DSN?: string;
	SENTRY_ENV?: string;
	SENTRY_RELEASE?: string;
	/**
	 * HMAC signing key for session-id cookies (bug #14). Set via
	 * `wrangler secret put SESSION_SIGNING_KEY`. When missing, the proxy
	 * falls back to unsigned session ids (dev only).
	 */
	SESSION_SIGNING_KEY?: string;
	/**
	 * Supabase JWT secret (HS256). Set via `wrangler secret put SUPABASE_JWT_SECRET`.
	 * Used to verify the caller's access token so logged-in users (and only them)
	 * see safety-gated content from high-risk countries. Missing → fail-closed
	 * (everyone treated as anonymous; gated content stays hidden).
	 */
	SUPABASE_JWT_SECRET?: string;
}

// Read endpoints: corpus is public, ACAO: *.
// Write endpoints: locked to ALLOWED_ORIGINS so the browser blocks cross-origin
// writes from random sites. (Server-side scrapers bypass CORS either way.)
const WRITE_PATHS = new Set(["/track", "/feedback", "/onboarding"]);
const SESSION_READ_PATHS = new Set(["/", "/search", "/trending", "/recommendations"]);
// Set on a /search response when its search was written to search_queries.
// The page uses it to avoid counting the same search again on a scope change.
export const SEARCH_COUNTED_HEADER = "X-Search-Counted";

// search_hybrid timeout for the keyword-only path (no query embedding). See the
// call site for the measurements — the default 4s in pgSearch.ts is below this
// path's normal runtime, which silently downgraded good results to the
// popularity fallback.
const KEYWORD_ONLY_RPC_TIMEOUT_MS = 9000;

// How long /search waits for the LLM query rewrite before going ahead without
// it (the call keeps running under ctx.waitUntil and caches its answer in KV).
// A KV hit resolves in a few ms, so these only bite on a first-time query.
export const REWRITE_BUDGET_MS_EN = 300;
export const REWRITE_BUDGET_MS_OTHER = 1200;

export { withBudget };

// The reranker (bge-reranker-base) reorders the top 20 on multi-word queries.
// Measured on prod 2026-11-05 it cost ~0.67s on every first-time multi-word
// search, after the database had already answered. It gets the same treatment
// as the rewrite: a short hot-path budget, and on a miss the database order is
// served while ctx.waitUntil lets the call finish into its KV cache, so a repeat
// of the same search (identical top 20) gets the reranked order.
export const RERANK_BUDGET_MS = 300;

// How long the hits wait for search_facets after search_hybrid has answered.
// On a miss the response carries facetsPending and the client re-sends the same
// body with {facetsOnly: true}; the late answer is cached under a key derived
// from the request for FACETS_CACHE_TTL_S, so that follow-up is usually a KV
// read and never touches search_hybrid.
export const FACETS_GRACE_MS = 150;
const FACETS_CACHE_TTL_S = 300;

/** Steps whose wall time /search records into debug.timings via track(). */
export type TimedStep = "rewriteMs" | "signalMs" | "recentMs" | "tagsMs" | "synonymsMs" | "embedMs" | "embedRewrittenMs";

/**
 * debug.timings. Background steps (rewriteMs, embedMs, …) are their own wall
 * time and overlap; *WaitMs, pgMs, rerankMs are time the request
 * was blocked. A step that did not run is absent, never 0.
 */
export type SearchTimings = Partial<
	Record<
		| TimedStep
		| "preMs"
		| "rewriteWaitMs"
		| "embedWaitMs"
		| "pgMs"
		| "pgHybridMs"
		| "pgFacetsMs"
		| "rerankMs"
		| "rerankWaitMs"
		| "totalMs",
		number
	>
>;

/** Why the hot path did or did not use the reranker's order. */
export type RerankOutcome = "skipped" | "used" | "failed" | "over_budget";

/** Why the hot path did or did not use the LLM rewrite. */
export type RewriteOutcome = "skipped" | "used" | "empty" | "over_budget";

/** The text handed to the embedding model: base query plus synonym terms. */
export function embedTextFor(base: string, synonyms: string[]): string {
	return synonyms.length ? `${base} ${synonyms.join(" ")}` : base;
}

export default {
	async scheduled(_event: ScheduledController, env: Env): Promise<void> {
		await syncTypesense(env);
		if (env.TYPESENSE_SYNC_KEY) await syncTypesenseSemantic(env);
	},
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const credentialedCors = getCorsHeadersOriginLocked(request, env);
		const useCredentialedCors = WRITE_PATHS.has(url.pathname) ||
			(SESSION_READ_PATHS.has(url.pathname) && !!credentialedCors["Access-Control-Allow-Origin"]);
		const cors = useCredentialedCors ? credentialedCors : getCorsHeaders(request, env);
		if (useCredentialedCors && SESSION_READ_PATHS.has(url.pathname)) {
			cors["X-Search-Session"] = "v2";
			cors["Access-Control-Allow-Headers"] += ", x-search-analytics";
		}
		if (request.method === "OPTIONS") return new Response(null, { headers: cors });

		// Existing per-IP, per-endpoint fixed-minute quota. /health bypasses.
		if (url.pathname !== "/health") {
			const rl = await rateLimit(env, request);
			Object.assign(cors, quotaHeaders(rl.limit, rl.remaining, rl.reset));
			if (cors["X-Search-Session"]) cors["Access-Control-Expose-Headers"] += `, X-Search-Session, ${SEARCH_COUNTED_HEADER}`;
			if (!rl.ok) {
				return json(
					{ error: "rate_limited", code: "rate_limited", retry_after: rl.retryAfter, limit: rl.limit, window_seconds: 60 },
					429,
					{ ...cors, "Retry-After": String(rl.retryAfter), "X-RateLimit-Limit": String(rl.limit) },
				);
			}
		}

		try {
			const publicResponse = publicApi(request, cors);
			if (publicResponse) return publicResponse;
			switch (url.pathname) {
				case "/health":
					return json({ ok: true, ts: Date.now() }, 200, cors);
				case "/":           // backward compat: old client POSTs to /
				case "/search":
					return await handleSearch(request, env, ctx, cors);
				case "/autocomplete":
					return await handleAutocomplete(request, env, cors);
				case "/trending":
					return await handleTrending(request, env, cors);
				case "/recommendations":
					return await handleRecommendations(request, env, cors);
				case "/go":
					return await handleGo(request, env, ctx);
				case "/go/registry":
					return await handleGoRegistry(env, cors);
				case "/track":
					return await handleTrack(request, env, cors);
				case "/onboarding":
					return await handleOnboarding(request, env, cors);
				case "/similar":
					return await handleSimilar(request, env, cors);
				case "/conversation":
					return await handleConversation(request, env, ctx, cors);
				case "/feedback":
					return await handleFeedback(request, env, cors);
				case "/admin/analytics":
					return await handleAnalytics(request, env, cors);
				default:
					return json({ error: "not found", code: "not_found" }, 404, cors);
			}
		} catch (e) {
			console.error("handler error", e);
			try {
				sentry(env, request, ctx)?.captureException(e);
			} catch {
				/* sentry best-effort */
			}
			return json({ error: "internal", code: "internal" }, 500, cors);
		}
	},
};

// ─────────────────────────────────────────────
// /search
// ─────────────────────────────────────────────
// Set (internally) on a 503 from a search that ran with a city read from the
// query. handleSearch then runs the search once more without that city.
const CITY_RETRY_HEADER = "X-QG-City-Failed";

/**
 * A city read from the query ("sauna belfast" -> Belfast) narrows the search.
 * It must never be the reason a search fails: if every backend fails with the
 * city applied, the same search runs once more without it, as before the city
 * filter existed. Measured on prod 2026-12-21: "Sauna belfast" answered 503
 * while "Sauna" answered normally.
 */
async function handleSearch(request: Request, env: Env, ctx: ExecutionContext, cors: HeadersInit): Promise<Response> {
	const copy = request.method === "POST" ? request.clone() : null;
	const first = await handleSearchOnce(request, env, ctx, cors);
	const city = first.headers.get(CITY_RETRY_HEADER);
	if (!city || !copy) return first;
	console.warn(`search with detected city "${city}" failed; retrying without the city filter`);
	const body = await copy.json<Record<string, unknown>>().catch(() => null);
	if (!body) return withoutRetryHeader(first);
	const retry = new Request(copy.url, {
		method: "POST",
		headers: copy.headers,
		body: JSON.stringify({ ...body, cityDetect: false }),
	});
	return withoutRetryHeader(await handleSearchOnce(retry, env, ctx, cors));
}

function withoutRetryHeader(response: Response): Response {
	if (!response.headers.has(CITY_RETRY_HEADER)) return response;
	const headers = new Headers(response.headers);
	headers.delete(CITY_RETRY_HEADER);
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handleSearchOnce(request: Request, env: Env, ctx: ExecutionContext, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const started = Date.now();
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;

	const knownCheck = rejectUnknown(
		body,
		["query", "filters", "hitsPerPage", "page", "user_id", "session_id", "lang", "debug", "facetsOnly", "groupBy", "perType", "cityDetect", "facetQuery"],
		"body",
	);
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);
	// Facet follow-up for a response that came back with facetsPending.
	const facetsOnly = body.facetsOnly === true;

	// Safety layer: only a verified-logged-in caller sees high-risk-country
	// (gated) content. The body's user_id is spoofable, so trust the signed JWT.
	// Resolved HERE, above the filter-only-browse branch below, rather than at the
	// top of the keyword pipeline: every URL-driven intent/browse surface returns
	// from that branch, and it used to call pgHybridSearch with no includeGated at
	// all — so a signed-in user in a criminalising country silently lost exactly
	// the content the safety layer gates for them. Every pgHybridSearch call site
	// must pass this; `src/__tests__/includeGated.test.ts` asserts it.
	const user_id = (await authenticatedUserId(request, env)) ?? undefined;
	const authed = !!user_id;

	// "Search within" a long facet list (tags, cities). Typesense only: the
	// Postgres facet RPC has no prefix query, so the page filters its own list.
	if (body.facetQuery !== undefined) {
		const fq = body.facetQuery as { field?: unknown; q?: unknown } | null;
		const field = typeof fq?.field === "string" && (FACET_QUERY_FIELDS as readonly string[]).includes(fq.field)
			? fq.field as (typeof FACET_QUERY_FIELDS)[number] : null;
		const prefix = typeof fq?.q === "string" ? fq.q.trim().slice(0, 60) : "";
		if (!field || !prefix) return json({ error: "facetQuery needs field and q", code: "invalid_param", field: "facetQuery" }, 400, cors);
		const ff = validFilters(body.filters);
		if (!ff.ok) return errorResponse(ff, cors);
		const target = typesenseTarget(request, env, authed);
		const fqQuery = typeof body.query === "string" && body.query.trim() ? body.query.trim().slice(0, MAX_QUERY_LEN) : "*";
		const fqTypes = [...new Set([ff.value.type, ...(ff.value.types ?? [])]
			.flatMap((type) => type ? [INDEX_TO_PG_TYPE[INDEX_MAP[type]]] : []).filter(Boolean))] as string[];
		const values = target && !directoryScopeRequiresLiveRead(fqTypes) && (target.structured ? supportsStructuredFilters(ff.value, 1, 0) : supportsPilotFilters(ff.value, 1, 0))
			? await typesenseFacetQuery(env, target, fqQuery, fqTypes, ff.value, field, prefix).catch(() => null)
			: null;
		return json(values
			? { facetDistribution: { [field]: values }, facetsOnly: true, processingTimeMS: Date.now() - started }
			: { facetDistribution: {}, facetQueryUnsupported: true, processingTimeMS: Date.now() - started },
		200, values ? { ...cors, "X-Search-Backend": "typesense" } : cors);
	}

	// Filter-only browse: an empty query with meaningful filters (tags, category,
	// audience, city, featured, price, date, …) browses the filtered set via
	// search_hybrid (empty query + filters returns the set ranked, with facets).
	// Powers the tag-glossary "Search everything tagged X" bridge and any
	// facet-only browse — the keyword pipeline below requires a real query, so
	// this branch runs first.
	if (typeof body.query === "string" && body.query.trim().length === 0) {
		const bf = validFilters(body.filters);
		if (!bf.ok) return errorResponse(bf, cors);
		const bFilters = bf.value;
		const bHppR = validInt(body.hitsPerPage, "hitsPerPage", { min: 1, max: MAX_HITS_PER_PAGE, default: 20, clamp: true });
		if (!bHppR.ok) return errorResponse(bHppR, cors);
		const bPageR = validInt(body.page, "page", { min: 0, max: MAX_PAGE, default: 0 });
		if (!bPageR.ok) return errorResponse(bPageR, cors);
		if (!hasBrowseFilters(bFilters) && !bFilters.bounds) {
			return json(
				{ hits: [], suggestions: [], facetDistribution: {}, processingTimeMS: Date.now() - started, reason: "empty_query_no_filters" },
				200,
				cors,
			);
		}
		const bTypes = [...(bFilters.type ? [bFilters.type] : []), ...(bFilters.types ?? [])]
			.map((t) => INDEX_MAP[t] || t)
			.filter((t) => ALL_INDEXES.includes(t));
		const bPgTypes = [...new Set(bTypes.map((i) => INDEX_TO_PG_TYPE[i]).filter(Boolean))] as string[];
		// Widen a tag filter to its narrower descendants (governed ontology). This
		// is the primary path for the "Search everything tagged X" hierarchy bridge.
		const bExpandedTags = await expandTagsWithNarrower(env, bFilters.tags);
		const typesense = typesenseTarget(request, env, authed);
		if (typesense?.structured && !directoryScopeRequiresLiveRead(bPgTypes) && supportsStructuredFilters(bFilters, bHppR.value, bPageR.value)) {
			const result = await typesenseSearch(env, typesense, "*", bPgTypes, {
				...bFilters, tags: bExpandedTags,
			}, bHppR.value, bPageR.value, false, DEFAULT_PER_TYPE).catch(() => null);
			if (result) return json({ ...result, processingTimeMS: Date.now() - started }, 200, { ...cors, "X-Search-Backend": "typesense" });
		}
		if (bFilters.bounds || bFilters.distinct) return searchUnavailable(cors);
		const browse = await pgHybridSearch(env, {
			query: "",
			queryVec: null,
			contentTypes: bPgTypes.length ? bPgTypes : null,
			filters: {
				city: bFilters.city || bFilters.location || undefined,
				country: bFilters.country || undefined,
				categories: bFilters.categories,
				cluster_ids: bFilters.cluster_ids,
				is_featured: bFilters.featured || undefined,
				is_free: bFilters.is_free,
				target_groups: bFilters.target_groups,
				tags: bExpandedTags,
			},
			includeGated: authed,
			lat: bFilters.lat ?? null,
			lng: bFilters.lng ?? null,
			radiusKm: bFilters.radius ?? null,
			dateFrom: bFilters.date_from ?? null,
			dateTo: bFilters.date_to ?? null,
			priceMin: bFilters.price_min ?? null,
			priceMax: bFilters.price_max ?? null,
			sort: bFilters.sort ?? null,
			hitsPerPage: bHppR.value,
			page: bPageR.value,
		}).catch((e) => {
			console.warn("pgBrowse", (e as Error).message);
			return null;
		});
		if (!browse) return searchUnavailable(cors);
		const bHits = browse.hits;
		return json(
			{
				hits: bHits,
				suggestions: bHits.slice(0, 5),
				nbHits: bHits.length,
				page: bPageR.value,
				hitsPerPage: bHppR.value,
				totalHits: browse.estimatedTotalHits,
				facetDistribution: reorderFacets(browse.facetDistribution, [], []),
				processingTimeMS: Date.now() - started,
				reason: "filter_browse",
			},
			200,
			cors,
		);
	}

	const queryR = validString(body.query, "query", { min: MIN_QUERY_LEN, max: MAX_QUERY_LEN });
	if (!queryR.ok) return errorResponse(queryR, cors);
	const q = queryR.value;

	// Bug #16: punctuation/emoji/control-only queries collapse to nothing
	// after tokenisation. Don't run the ranking pipeline on no signal.
	const tokens = tokenize(q);
	if (tokens.length === 0) {
		return json(
			{ hits: [], suggestions: [], facetDistribution: {}, processingTimeMS: Date.now() - started, reason: "empty_after_tokenize" },
			200,
			cors,
		);
	}

	// Non-Latin script (CJK/Cyrillic/…) flows through the normal Postgres
	// pipeline: search_hybrid's trigram leg matches non-Latin titles directly
	// (search_documents stores native-script city/venue titles), so the old
	// The old city-alias special-case is no longer needed.

	const filtersR = validFilters(body.filters);
	if (!filtersR.ok) return errorResponse(filtersR, cors);
	const filters: ValidatedFilters = filtersR.value;

	// City in the query ("gay sauna belfast") -> restrict results to it. The
	// reader can turn this off ("search everywhere"), which the page sends as
	// cityDetect: false. Started now so it runs beside the embedding.
	const cityDetect = body.cityDetect !== false;
	const detectedCityP: Promise<string | null> =
		cityDetect && !filters.city && !filters.location ? pgDetectCity(env, q) : Promise.resolve(null);

	const hppR = validInt(body.hitsPerPage, "hitsPerPage", { min: 1, max: MAX_HITS_PER_PAGE, default: 20, clamp: true });
	if (!hppR.ok) return errorResponse(hppR, cors);
	const hitsPerPage = hppR.value;

	const pageR = validInt(body.page, "page", { min: 0, max: MAX_PAGE, default: 0 });
	if (!pageR.ok) return errorResponse(pageR, cors);
	const page = pageR.value;

	// Grouped overview (see grouping.ts): one section per content type.
	const groupByR = validGroupBy(body.groupBy);
	if (!groupByR.ok) return errorResponse(groupByR, cors);
	const groupBy = groupByR.value;
	const perTypeR = validInt(body.perType, "perType", { min: 1, max: MAX_PER_TYPE, default: DEFAULT_PER_TYPE, clamp: true });
	if (!perTypeR.ok) return errorResponse(perTypeR, cors);
	const perType = perTypeR.value;

	const lang = (typeof body.lang === "string" && ["en", "de", "es", "fr"].includes(body.lang) ? body.lang : "en") as "en" | "de" | "es" | "fr";
	const session_id = await verifiedSessionId(request, env);
	const debug = body.debug === true;
	// Whether this request is a search to count in search_queries: the first
	// page of a search the site reports as opted in. Later pages and the
	// facets-only follow-up repeat a search that was already counted. The
	// response carries SEARCH_COUNTED_HEADER when it was, so the page knows
	// which search the row belongs to (src/lib/searchFetch.ts).
	const countable = page === 0 && !facetsOnly && request.headers.get("X-Search-Analytics") === "1" &&
		new Headers(cors).get("X-Search-Session") === "v2";

	const typesense = typesenseTarget(request, env, authed);
	const algolia = pilotKey(request, env);
	const backend = typesense ? "typesense" : "algolia";
	const supported = typesense?.structured
		? supportsStructuredFilters(filters, hitsPerPage, page)
		: supportsPilotFilters(filters, hitsPerPage, page);
	const types = [...new Set([filters.type, ...(filters.types ?? [])]
		.flatMap((type) => type ? [INDEX_TO_PG_TYPE[INDEX_MAP[type]]] : [])
		.filter(Boolean))];
	if (!directoryScopeRequiresLiveRead(types) && (typesense || algolia) && (!facetsOnly || typesense?.structured) && supported) {
		const pilotCity = await detectedCityP;
		const pilotFilters = { ...filters, ...(pilotCity ? { city: pilotCity } : {}),
			...(typesense?.structured && filters.tags?.length
				? { tags: await expandTagsWithNarrower(env, filters.tags) } : {}),
		};
		const useHybrid = typesense?.structured && env.TYPESENSE_SEMANTIC_KEY && page === 0
			&& !facetsOnly && !filters.distinct && (!filters.sort || filters.sort === "relevance") && groupBy !== "type"
			&& new URL(request.url).searchParams.get("search_mode") === "hybrid";
		const hybrid = useHybrid ? await (async () => {
			const vector = await withBudget(
				embed(env, q, { model: DEFAULT_EMBED_MODEL, waitUntil: (task) => ctx.waitUntil(task) }).catch(() => null),
				900,
			);
			return vector && typesense ? typesenseHybrid(env, typesense, q, types, pilotFilters, hitsPerPage, vector) : null;
		})().catch(() => null) : null;
		const result = hybrid ?? await (typesense
			? typesenseSearch(env, typesense, q, types, pilotFilters,
				facetsOnly ? 1 : hitsPerPage, facetsOnly ? 0 : page, !facetsOnly && groupBy === "type", perType)
			: algoliaSearch(env, algolia!, q, types, pilotFilters, hitsPerPage, page, groupBy === "type", perType))
			.catch((error: Error) => {
				console.warn(`${backend} pilot search${pilotCity ? ` (city "${pilotCity}")` : ""}`, error.message);
				return null;
			});
		if (result) {
			const processingTimeMS = Date.now() - started;
			if (facetsOnly) {
				return json({
					facetDistribution: reorderFacets(result.facetDistribution, [], []),
					facetsOnly: true, processingTimeMS,
				}, 200, { ...cors, "X-Search-Backend": backend });
			}
			const counted = countable && (groupBy !== "type" || !types.length);
			if (counted) {
				const shown = "groups" in result
					? result.groups.reduce((total, group) => total + group.hits.length, 0)
					: result.nbHits;
				ctx.waitUntil(logSearch(env, {
					p_session_id: session_id ?? null,
					p_query: q,
					p_lang: lang,
					p_filters: pilotFilters,
					p_n_results: shown,
					p_took_ms: processingTimeMS,
					p_had_rewrite: false,
				}, syntheticTrafficReason(request)).catch(() => void 0));
			}
			return json(
				{ ...result, ...(pilotCity ? { cityFilter: pilotCity } : {}), processingTimeMS, debug: debug ? { backend } : undefined },
				200,
				{ ...cors, "X-Search-Backend": backend, ...(counted ? { [SEARCH_COUNTED_HEADER]: "1" } : {}) },
			);
		}
	}
	// The fallback RPC cannot preserve Typesense's box or grouping semantics.
	if (filters.bounds || filters.distinct) return searchUnavailable(cors, (await detectedCityP) ?? undefined);

	// Query rewrite: translates non-EN, extracts intent hints (city, type), adds synonyms.
	// Enabled when lang != en OR query is short (< 3 words). Skipped for power queries.
	const shouldRewrite = lang !== "en" || q.split(/\s+/).length < 3;
	//
	// THE REWRITE MAY NOT HOLD UP THE SEARCH. It is an LLM call (5s hard cap)
	// that used to run serially BEFORE the embedding, so every first-time
	// query paid for it in full: measured on prod 2026-11-04, an uncached
	// one-word query took 3.7s against 1.8s for the same shape with no
	// rewrite. It now gets a short budget on the hot path — a KV hit resolves
	// in milliseconds and is used as before — and on a miss the search goes
	// ahead without it while ctx.waitUntil lets the call finish and populate
	// KV, so the SECOND search for the same query gets the translation and
	// synonyms. Non-English queries get a longer budget because the
	// translation is what drives cross-language recall on the vector arm.
	// Meanwhile the embedding of the literal query starts immediately and is
	// reused whenever the rewrite adds nothing (or misses its budget).
	// Per-step wall times, returned under debug.timings. Steps overlap (most run
	// in parallel), so they do not sum to totalMs; the *WaitMs entries are the
	// time the request actually spent blocked on that step.
	const timings: SearchTimings = { preMs: Date.now() - started };
	const track = <T,>(name: TimedStep, p: Promise<T>): Promise<T> => {
		const t = Date.now();
		return p.finally(() => {
			timings[name] = Date.now() - t;
		});
	};
	let rewriteSettled = false;
	const rewritePromise: Promise<RewrittenQuery | null> = shouldRewrite
		? track("rewriteMs", rewriteQuery(env, q, lang).catch(() => null)).finally(() => {
				rewriteSettled = true;
			})
		: Promise.resolve(null);
	if (shouldRewrite) ctx.waitUntil(rewritePromise);
	const embedModel = env.EMBED_MODEL || DEFAULT_EMBED_MODEL;
	const sessionKey = user_id ? `u:${user_id}` : session_id ? `s:${session_id}` : null;
	// Independent of the rewrite: start now, await later.
	const signalP = track("signalMs", loadSignal(env, { user_id, session_id }));
	const recentP = track("recentMs", sessionKey ? loadRecentSeen(env, sessionKey) : Promise.resolve(new Set<string>()));
	const tagsP = track("tagsMs", expandTagsWithNarrower(env, filters.tags));
	const pgSyns = await track("synonymsMs", loadActiveSynonyms(env));
	const literalEmbedText = embedTextFor(q, Array.from(new Set<string>(expandWithPgSynonyms(q, pgSyns, { locale: lang }))));
	// Sub-steps of the embedding, for debug.embedDetail. The KV write runs under
	// waitUntil: the vector is already in hand by then.
	const embedDetail: EmbedTimings = {};
	const bg = (p: Promise<unknown>) => ctx.waitUntil(p);
	const literalVecP = track(
		"embedMs",
		embed(env, literalEmbedText, {
			cacheKey: `q:${embedModel}:${lang}:${literalEmbedText}`,
			waitUntil: bg,
			timings: embedDetail,
		}),
	);
	const rewriteWaitStart = Date.now();
	const rewrite = shouldRewrite
		? await withBudget(rewritePromise, lang === "en" ? REWRITE_BUDGET_MS_EN : REWRITE_BUDGET_MS_OTHER)
		: null;
	timings.rewriteWaitMs = Date.now() - rewriteWaitStart;
	const rewriteOutcome: RewriteOutcome = !shouldRewrite
		? "skipped"
		: rewrite
			? "used"
			: rewriteSettled
				? "empty"
				: "over_budget";

	// THE REWRITE AUGMENTS. IT MUST NEVER REPLACE.
	//
	// Until 2026-09-02 this line read `const effectiveQ = rewrite?.q_en || q` and
	// that single value drove BOTH search arms, so an LLM translation silently
	// became the query. Measured on prod: `Heldenbar` (a Zürich event series with
	// 23 keyword matches, German for "heroes' bar") returned 288 hits, none of
	// them Heldenbar, led by `Hero` at 0.130873 — byte-identical to the score
	// `search_hybrid('hero bar', vec => null)` produces, i.e. the query the user
	// typed never reached Postgres at all.
	//
	// The two arms want DIFFERENT strings, and search_hybrid takes only one
	// `p_query`, so the split has to happen here:
	//
	//   keywordQ — always the user's literal words. The keyword arm is
	//     `search_tsv @@ websearch_to_tsquery('simple', …)` OR `title % q`, and
	//     'simple' means no stemming, no stop-words, no language processing. It
	//     is a LITERAL matcher whose entire value is that the string is the one
	//     the user typed, and it is what earns the +0.08 `exact_title` term.
	//     Handing it a machine translation converts the only exact arm we have
	//     into a second, worse guess — and a venue/event name is a proper noun,
	//     which is precisely what a translator destroys.
	//
	//   embedQ — the translation (plus LLM + Postgres synonyms, below). Cross-
	//     language matching belongs on the vector arm, which is where a
	//     translation genuinely buys recall. `schwul → gay` keeps working, and
	//     keeps its keyword recall too: measured, `search_hybrid('schwul')`
	//     matches 182 German-language documents that the old code THREW AWAY by
	//     replacing the query with 'gay bar'.
	//
	// MEASURED ALTERNATIVE, REJECTED: OR-unioning the two into one p_query
	// (`'Heldenbar or hero bar'` — websearch_to_tsquery does support `or`) nulls
	// `exact_title`, because that term compares the whole string. Heldenbar
	// 0.2207 → 0.1406 with `Hero` intruding at rank 3; Berghain 0.2314 → 0.2014
	// with Klubnacht events taking ranks 2-5; `schwul or gay bar` returns a
	// top-5 with no German result in it at all. It also dilutes the `title % q`
	// trigram that provides typo tolerance: similarity('Heldenbar', …) falls
	// 1.000 → 0.556, and a typo'd 'Heldnbar' falls 0.583 → 0.350 against a 0.3
	// threshold. Worse on all three controls, so: split, don't concatenate.
	const keywordQ = q;
	const translatedQ =
		rewrite?.q_en && rewrite.q_en.trim() && rewrite.q_en.trim().toLowerCase() !== q.trim().toLowerCase()
			? rewrite.q_en.trim()
			: null;
	const embedQ = translatedQ ?? q;
	const mergedFilters: ValidatedFilters = { ...filters };
	// Only trust an LLM-extracted city when the user actually typed it (in the
	// original or translated query). The model hallucinates associations —
	// "rock hudson" → city "new york" — and a hallucinated city becomes a HARD
	// SQL filter that excludes the real result entirely (and the bad rewrite is
	// KV-cached for 30 days). Substring check is deterministic and keeps the
	// legit "bars in new york" extraction working.
	const rewriteCity = rewrite?.city ?? undefined;
	// A bare city ("berlin") is NOT a filter: see cityFilterApplies. Typed AND
	// with a topic ("bars in berlin") still narrows to the city.
	const rewriteCityTyped = cityDetect && cityFilterApplies([q, embedQ], rewriteCity);
	// The LLM city only fires when the rewrite ran and made its budget, which
	// for most first-time queries it does not. search_detect_city is the
	// deterministic path: it reads the city straight off the query.
	const detectedCity = await detectedCityP;
	// Set when a city was taken from the query (not from an explicit filter),
	// so the page can say "only results in X" and offer to search everywhere.
	let autoCity: string | undefined;
	if (!mergedFilters.city && !mergedFilters.location) {
		if (detectedCity) autoCity = detectedCity;
		else if (rewriteCityTyped) autoCity = rewriteCity;
		if (autoCity) mergedFilters.city = autoCity;
	}
	// Normalise type/types: collapse `type` into `types` for downstream code.
	// Note: rewrite.type_hint is intentionally NOT used to narrow indexes.
	// Doing so previously caused single-word city queries ("berlin") to be
	// restricted to cities, where typo tolerance
	// pushed Berlin out of the top 75 hits and yielded irrelevant results.
	// We rely on the exact-title boost in personalizedRank instead.
	const allTypes: string[] = [
		...(mergedFilters.type ? [mergedFilters.type] : []),
		...(mergedFilters.types ?? []),
	];

	const requestedIndexes: string[] = allTypes.length
		? [...new Set<string>(allTypes.map((t) => INDEX_MAP[t] || t).filter((t) => ALL_INDEXES.includes(t)))]
		: ALL_INDEXES;

	// Postgres-backed synonyms (search_synonyms WHERE status='active'),
	// cached in Worker KV (5 min). Augments the LLM rewrite synonyms.
	// Fail-open on KV / Supabase errors — empty list is fine.
	// Expanded over the original AND the translation, not the translation alone:
	// a de-locale synonym row keyed on the word the user actually typed could
	// never fire once `q_en` had replaced it.
	const pgExpansionTerms = expandWithPgSynonyms(
		translatedQ ? `${q} ${translatedQ}` : q,
		pgSyns,
		{ locale: lang },
	);
	const allSynonyms = Array.from(
		new Set<string>([...(rewrite?.synonyms ?? []), ...pgExpansionTerms]),
	);

	// Vector arm only. The keyword arm gets `keywordQ` (see pgArgs below).
	const embedText = embedTextFor(embedQ, allSynonyms);
	// Reuse the speculative literal embedding when the rewrite changed nothing
	// (the common case on a first-time query, where it missed its budget).
	const embedReused = embedText === literalEmbedText;
	if (!embedReused) ctx.waitUntil(literalVecP);
	const parallelWaitStart = Date.now();
	const [qVec, signal, recent] = await Promise.all([
		embedReused
			? literalVecP
			: track(
					"embedRewrittenMs",
					embed(env, embedText, { cacheKey: `q:${embedModel}:${lang}:${embedText}`, waitUntil: bg }),
				),
		signalP,
		recentP,
	]);
	timings.embedWaitMs = Date.now() - parallelWaitStart;

	// Compose biased vector in JS (weighted mean over signal.biasItems, normalized).
	// qVec is null when the embedding model is unavailable; keep it null all the way
	// down so search_hybrid degrades to keyword-only rather than fusing against a
	// meaningless vector (see the catch in ai.ts embed()).
	const biasVec = computeBias(signal.biasItems);
	const blendedVec = qVec && biasVec ? blendVectors(qVec, biasVec, 0.7) : qVec;

	const pgTypes = requestedIndexes
		.map((i) => INDEX_TO_PG_TYPE[i])
		.filter(Boolean) as string[];

	// Widen a tag filter to include its narrower descendants (governed ontology).
	// Fail-open: returns the original tags on any error.
	// mergedFilters.tags is never touched by the rewrite, so the expansion
	// started before it is the same one.
	const expandedTags = await tagsP;

	const pgArgs: PgSearchArgs = {
		// The user's literal words — never the translation. See the keywordQ /
		// embedQ split above.
		query: keywordQ,
		queryVec: blendedVec,
		contentTypes: pgTypes.length ? pgTypes : null,
		filters: {
			city: mergedFilters.city || mergedFilters.location || undefined,
			country: mergedFilters.country || undefined,
			categories: mergedFilters.categories,
			cluster_ids: mergedFilters.cluster_ids,
			is_featured: mergedFilters.featured || undefined,
			is_free: mergedFilters.is_free,
			target_groups: mergedFilters.target_groups,
			tags: expandedTags,
		},
		lat: mergedFilters.lat ?? null,
		lng: mergedFilters.lng ?? null,
		radiusKm: mergedFilters.radius ?? null,
		dateFrom: mergedFilters.date_from ?? null,
		dateTo: mergedFilters.date_to ?? null,
		priceMin: mergedFilters.price_min ?? null,
		priceMax: mergedFilters.price_max ?? null,
		sort: mergedFilters.sort ?? null,
		includeGated: authed,
		hitsPerPage,
		page,
	};

	// search_hybrid fuses keyword (FTS+trigram) + vector via RRF in SQL, so it
	// replaces both the old multi-search and personalized_semantic_search.
	//
	// Keyword-only (no embedding) is markedly SLOWER than the hybrid path: the vnn
	// top-200 admission normally narrows the candidate set before ranking, and
	// without a vector the FTS arm ranks a much wider set. Measured on prod
	// 2026-08-01 while Workers AI was down: ~2.4-2.9s at limit 3 and 4.7s at
	// limit 20, against the default 4s RPC timeout — so roughly 1 in 5 queries
	// timed out and fell back to the popularity list, i.e. correct results were
	// computed and then thrown away. Give that path headroom; the healthy hybrid
	// path keeps the tight default so it still fails fast.
	// Facets depend on the keyword string, the vector (via embedText), the facet
	// filters and the gating flag — never on the user, so the cache is shared.
	const facetsKey = `fx:${await sha256(
		JSON.stringify([keywordQ, embedText, pgArgs.contentTypes, pgArgs.filters, pgArgs.lat, pgArgs.lng, pgArgs.radiusKm, authed]),
	)}`;
	if (facetsOnly) {
		// Keyed on this request's own inputs, including the gating flag, so a
		// follow-up can only ever read the counts its own search would compute.
		const cached = await env.EMBED_CACHE.get(facetsKey, { type: "json" }).catch(() => null);
		if (cached && typeof cached === "object") {
			return json(
				{
					facetDistribution: reorderFacets(
						cached as Record<string, Record<string, number>>,
						signal.recent_tags || [],
						signal.interests || [],
					),
					facetsOnly: true,
					processingTimeMS: Date.now() - started,
				},
				200,
				cors,
			);
		}
	}
	const pgOpts: PgSearchOptions = facetsOnly
		? { skipHits: true }
		: {
					facetsGraceMs: FACETS_GRACE_MS,
					onFacetsLate: (late) =>
						ctx.waitUntil(
							late
								.then((f) =>
									f && Object.keys(f).length
										? env.EMBED_CACHE.put(facetsKey, JSON.stringify(f), { expirationTtl: FACETS_CACHE_TTL_S })
										: undefined,
								)
								.catch(() => undefined),
						),
				};
	// Count the initial search once, and only when the site reports opt-in.
	// Shared by the flat and the grouped path so the consent gate cannot drift.
	// Returns whether the search was counted; the response then carries
	// SEARCH_COUNTED_HEADER so the page does not count it again on a scope change.
	const logInitialSearch = (nResults: number, tookMs: number): boolean => {
		if (!countable) return false;
		ctx.waitUntil(
			logSearch(env, {
				p_session_id: session_id ?? null,
				p_query: q,
				p_lang: lang,
				p_filters: mergedFilters,
				p_n_results: nResults,
				p_took_ms: tookMs,
				p_had_rewrite: !!rewrite,
			}, syntheticTrafficReason(request)).catch(() => void 0),
		);
		return true;
	};

	// ── Grouped overview ──────────────────────────────────────────────────
	// One search_hybrid per content type (same args, one type each), plus one
	// mixed call that only decides SECTION ORDER. Rewrite, synonyms and the
	// embedding above ran once and are shared by every call. Within a section
	// the ranking is the scoped list's own (same SQL, same personalizedRank +
	// prioritizeQueryMatches, same page size), so the first hits under
	// "See all" match the section. The reranker is skipped: it would mean one
	// model call per section.
	if (groupBy === "type" && !facetsOnly) {
		const groupTypes = pgTypes.length
			? GROUP_TYPES.filter((t) => pgTypes.includes(t))
			: [...GROUP_TYPES];
		const rpcTimeout = pgArgs.queryVec ? undefined : KEYWORD_ONLY_RPC_TIMEOUT_MS;
		const groupedStart = Date.now();
		const groupErrors: string[] = [];
		// includeGated is set at each call site (tests/includeGated.test.ts checks it there).
		const typeArgs = { ...pgArgs, hitsPerPage, page: 0 };
		const searchOne = (t: string) =>
			pgHybridSearch(
				env,
				{ ...typeArgs, contentTypes: [t], includeGated: authed },
				rpcTimeout,
				{ skipFacets: true },
			).catch((e) => {
				groupErrors.push(t);
				console.warn(`pgHybridSearch grouped:${t}`, (e as Error).message);
				return null;
			});
		// The small types go out as ONE request (search_hybrid_by_type); each costs
		// 10-50 ms in the database but ~150 ms as its own request, and 13 parallel
		// requests contend (see BATCHED_GROUP_TYPES). A batch of one is just a call.
		const batched = groupTypes.filter((t) => BATCHED_GROUP_TYPES.has(t));
		const useBatch = batched.length >= 2;
		const separate = useBatch ? groupTypes.filter((t) => !BATCHED_GROUP_TYPES.has(t)) : groupTypes;
		const [mixed, separateRes, batchRes] = await Promise.all([
			pgHybridSearch(
				env,
				// Same size as the flat search. Measured on prod 2026-11-27: at 50 this
				// call took ~1.95s for "berlin" (vs ~0.87s at 20) and alone pushed the
				// grouped p95 to 1.9x the flat search. A type whose first hit is not in
				// the top 20 is ordered by its total instead (orderGroups).
				{ ...pgArgs, includeGated: authed, hitsPerPage, page: 0 },
				rpcTimeout,
				pgOpts,
			).catch((e) => {
				console.warn("pgHybridSearch grouped:mixed", (e as Error).message);
				return null;
			}),
			Promise.all(separate.map(searchOne)),
			useBatch
				? pgHybridSearchByType(env, { ...typeArgs, includeGated: authed }, batched, rpcTimeout).catch((e) => {
						console.warn("pgHybridSearch grouped:batch", (e as Error).message);
						return null;
					})
				: Promise.resolve(null),
		]);
		const results = new Map<string, PgSearchResult | null>();
		separate.forEach((t, i) => results.set(t, separateRes[i]));
		if (useBatch) {
			if (batchRes) {
				for (const t of batched) {
					const r = batchRes.get(t) ?? null;
					if (!r) groupErrors.push(t);
					results.set(t, r);
				}
			} else {
				// The batch failed (or search_hybrid_by_type is not deployed yet):
				// search those types one by one rather than drop their sections.
				const fallback = await Promise.all(batched.map(searchOne));
				batched.forEach((t, i) => results.set(t, fallback[i]));
			}
		}
		const perType_ = groupTypes.map((t) => results.get(t) ?? null);
		timings.pgMs = Date.now() - groupedStart;
		// The mixed call only decides ORDER. If it fails (a cold broad query
		// can run close to the RPC timeout) the sections are still good:
		// order them by total instead of throwing them all away. Only a
		// search where every call failed is unavailable.
		if (!mixed && perType_.every((r) => r === null)) return searchUnavailable(cors, autoCity);
		if (mixed) {
			timings.pgHybridMs = mixed.hybridMs;
			if (!mixed.facetsPending) timings.pgFacetsMs = mixed.facetsMs;
		}

		const mixedRanked = mixed
			? prioritizeQueryMatches(personalizedRank(mixed.hits, signal, recent, q), q)
			: [];
		const groups: SearchGroup<Record<string, unknown>>[] = [];
		groupTypes.forEach((t, i) => {
			const res = perType_[i];
			if (!res) return;
			const hits = prioritizeQueryMatches(personalizedRank(res.hits, signal, recent, q), q).slice(0, perType);
			groups.push({ type: t, total: res.estimatedTotalHits, hits });
		});
		const ordered = orderGroups(mixedRanked, groups, q);
		const processingTimeMS = Date.now() - started;
		timings.totalMs = processingTimeMS;
		// An All-tab search is a search: until #5850 opted-in searches on the
		// overview were never logged. A request restricted to some types is the
		// client re-fetching sections that failed (or a scoped probe), not a new
		// search, so it is not counted a second time. p_n_results is the number
		// of hits shown across all sections, the counterpart of the scoped list's
		// page length. If nothing was shown because calls FAILED, zero results
		// is not established: the page falls back to the flat list, which counts it.
		const shown = ordered.reduce((n, g) => n + g.hits.length, 0);
		const counted = !allTypes.length && !(shown === 0 && (groupErrors.length > 0 || !mixed)) &&
			logInitialSearch(shown, processingTimeMS);
		return json(
			{
				groupBy: "type",
				// City read from the query and applied as a filter (see autoCity).
				...(autoCity ? { cityFilter: autoCity } : {}),
				perType,
				groups: ordered,
				// Without the mixed call, the sum of the sections stands in.
				totalHits: mixed ? mixed.estimatedTotalHits : ordered.reduce((n, g) => n + g.total, 0),
				processingTimeMS,
				facetDistribution: mixed
					? reorderFacets(mixed.facetDistribution, signal.recent_tags || [], signal.interests || [])
					: {},
				...(mixed?.facetsPending ? { facetsPending: true } : {}),
				...(mixed ? { typeOrder: mixedTypeOrder(mixedRanked) } : { orderFallback: true }),
				...(groupErrors.length ? { groupErrors } : {}),
				debug: debug ? { backend: "pg", grouped: true, timings, embedFailed: qVec === null, rewrite } : undefined,
			},
			200,
			counted ? { ...cors, [SEARCH_COUNTED_HEADER]: "1" } : cors,
		);
	}

	const pgStart = Date.now();
	const pg = await pgHybridSearch(
		env,
		pgArgs,
		pgArgs.queryVec ? undefined : KEYWORD_ONLY_RPC_TIMEOUT_MS,
		pgOpts,
	).catch((e) => {
		console.warn("pgHybridSearch", (e as Error).message);
		return null;
	});
	timings.pgMs = Date.now() - pgStart;
	if (!pg) return searchUnavailable(cors, autoCity);
	if (!facetsOnly) timings.pgHybridMs = pg.hybridMs;
	if (!pg.facetsPending) timings.pgFacetsMs = pg.facetsMs;
	if (facetsOnly) {
		return json(
			{
				facetDistribution: reorderFacets(pg.facetDistribution, signal.recent_tags || [], signal.interests || []),
				facetsOnly: true,
				processingTimeMS: Date.now() - started,
			},
			200,
			cors,
		);
	}
	const fused = pg.hits;
	const facetDistribution = pg.facetDistribution;
	const totalHits = pg.estimatedTotalHits;
	const dbg = { pgSize: fused.length, fusedSize: fused.length };

	// Explicit sorts are already applied across the full result set in SQL.
	const explicitSort = !!mergedFilters.sort && mergedFilters.sort !== "relevance";
	let ranked = explicitSort ? fused : personalizedRank(fused, signal, recent, q);

	let rerankOutcome: RerankOutcome = "skipped";
	if (!explicitSort && env.ENABLE_RERANKER === "1" && tokens.length >= 2) {
		const pool = ranked.slice(0, 20);
		const contexts = pool.map((hit) => `${hit.title ?? ""}. ${hit.description ?? ""}`.slice(0, 400));
		const rerankStart = Date.now();
		let rerankSettled = false;
		const rerankP = rerank(env, q, contexts)
			.catch(() => null)
			.finally(() => {
				rerankSettled = true;
				timings.rerankMs = Date.now() - rerankStart;
			});
		const modelOrder = await withBudget(rerankP, RERANK_BUDGET_MS);
		timings.rerankWaitMs = Date.now() - rerankStart;
		if (!rerankSettled) {
			// Finish in the background so rerank()'s KV cache answers the repeat.
			ctx.waitUntil(rerankP);
			rerankOutcome = "over_budget";
		} else rerankOutcome = modelOrder ? "used" : "failed";
		if (modelOrder) {
			// Treat model output as scores for existing hits. Partial, duplicate,
			// and invalid indexes must never change the membership of a page.
			const scores = new Map<number, number>();
			for (const row of modelOrder) {
				if (Number.isInteger(row.index) && row.index >= 0 && row.index < pool.length &&
					Number.isFinite(row.score) && !scores.has(row.index)) {
					scores.set(row.index, row.score);
				}
			}
			const rescored = pool.map((hit, index) => ({ ...hit, _rerank: scores.get(index) }));
			rescored.sort((a, b) => (b._rerank ?? -Infinity) - (a._rerank ?? -Infinity));
			ranked = [...rescored, ...ranked.slice(pool.length)];
		}
	}
	const final = (explicitSort ? ranked : prioritizeQueryMatches(ranked, q)).slice(0, hitsPerPage);

	// Personalized facet reorder: user interest tags first, then by count.
	const reorderedFacets = reorderFacets(facetDistribution, signal.recent_tags || [], signal.interests || []);

	const processingTimeMS = Date.now() - started;
	timings.totalMs = processingTimeMS;

	const counted = logInitialSearch(final.length, processingTimeMS);

	return json(
		{
			hits: final,
			...(autoCity ? { cityFilter: autoCity } : {}),
			suggestions: final.slice(0, 5),
			nbHits: final.length,
			page,
			hitsPerPage,
			totalHits,
			processingTimeMS,
			facetDistribution: reorderedFacets,
			// Present only when the counts did not make the grace window; the
			// client re-sends the same body with {facetsOnly: true}.
			...(pg.facetsPending ? { facetsPending: true } : {}),
			debug: debug
				? {
						backend: "pg",
						biasApplied: !!biasVec,
						biasEvents: signal.biasItems?.length || 0,
						pgSize: dbg.pgSize,
						fusedSize: dbg.fusedSize,
						embedModel,
						// true => the embedding call failed and this was a keyword-only
						// search. Makes an AI outage visible instead of silently degrading.
						embedFailed: qVec === null,
						reranker: env.ENABLE_RERANKER === "1",
						timings,
						rewriteOutcome,
						rerankOutcome,
						embedReused,
						embedDetail,
						pgFailed: pg === null,
						rewrite,
						// Both arms, separately — a single `effectiveQ` is what hid
						// the rewrite-replaces-the-query defect for as long as it did.
						keywordQ,
						embedQ,
						embedText,
					}
				: undefined,
		},
		200,
		counted ? { ...cors, [SEARCH_COUNTED_HEADER]: "1" } : cors,
	);
}

// ─────────────────────────────────────────────
// /track
// ─────────────────────────────────────────────
// Per-event-type metadata schemas. Anything not listed here is rejected — see
// validation.validMetadata + sanitiseStoredString. This blocks the XSS/SQL
// injection vector demonstrated in bug #11 (a `<script>` literal landing in
// stored metadata that admin tooling later renders unescaped).
const METADATA_KEYS_BY_EVENT: Record<string, readonly string[]> = {
	click: ["source", "position", "query"],
	view: ["source", "duration_ms", "slug", "path"],
	save: ["source"],
	favorite: ["source"],
	book: ["source", "amount", "currency"],
	attend: ["source"],
	dismiss: ["source", "query"],
	// Search UX telemetry — feeds search analytics dashboards.
	search_submit: ["query", "scope", "filters_count", "source"],
	facet_apply: ["facet", "value", "query"],
	zero_results: ["query", "scope"],
};

// Record one search in search_queries. `synthetic` tags automated traffic
// (see syntheticTraffic.ts) so the analytics can exclude it.
//
// The worker and the migration that adds p_synthetic_reason deploy from the
// same merge, in no guaranteed order. PostgREST resolves functions by argument
// name, so the 8-argument call answers 404 (PGRST202) against the old
// function. Retry without the tag rather than lose the row: an untagged row
// is visible in the analytics, a lost one is not visible anywhere.
async function logSearch(env: Env, args: Record<string, unknown>, synthetic: string | null): Promise<void> {
	const post = (body: Record<string, unknown>) =>
		fetch(`${env.SUPABASE_URL}/rest/v1/rpc/log_search`, {
			method: "POST",
			headers: {
				apikey: env.SUPABASE_SERVICE_KEY,
				authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
		});
	const res = await post({ ...args, p_synthetic_reason: synthetic });
	if (res.status === 404) await post(args);
}

async function handleTrack(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;

	const knownCheck = rejectUnknown(
		body,
		["user_id", "session_id", "event_type", "entity_type", "entity_id", "metadata"],
		"body",
	);
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const eventR = validTrackEvent(body.event_type);
	if (!eventR.ok) return errorResponse(eventR, cors);
	const event_type = eventR.value;

	const entityTypeR = validEntityType(body.entity_type);
	if (!entityTypeR.ok) return errorResponse(entityTypeR, cors);
	const entity_type = entityTypeR.value;

	// Search-UX telemetry events use a synthetic "search" entity where the id
	// is the query string itself (not a UUID). Skip the UUID guard for those.
	const isSearchUxEvent =
		event_type === "search_submit" || event_type === "facet_apply" || event_type === "zero_results";
	let entity_id: string;
	if (isSearchUxEvent && entity_type === "search") {
		const eidR = validString(body.entity_id, "entity_id", { max: 200, trim: true });
		if (!eidR.ok) return errorResponse(eidR, cors);
		entity_id = eidR.value;
	} else {
		const entityIdR = validUuid(body.entity_id, "entity_id");
		if (!entityIdR.ok) return errorResponse(entityIdR, cors);
		entity_id = entityIdR.value;
	}

	const allowedKeys = METADATA_KEYS_BY_EVENT[event_type] ?? [];
	const metadataR = validMetadata(body.metadata, allowedKeys);
	if (!metadataR.ok) return errorResponse(metadataR, cors);
	const metadata = metadataR.value;

	const session = await resolveSession(request, env);
	const session_id = session.sid;

	// Mint a cookie on the first call. Require a round trip before recording.
	if (!session.verified) {
		const headers: Record<string, string> = { ...(cors as Record<string, string>) };
		if (session.setCookie) headers["Set-Cookie"] = session.setCookie;
		// 202, not 200-with-ok:true. Reporting success for a write that did
		// not happen is the exact failure this codebase keeps rediscovering.
		return json(
			{ ok: false, recorded: false, reason: "unverified_session", session_verified: false },
			202,
			headers,
		);
	}

	const user_id = (await authenticatedUserId(request, env)) ?? undefined;
	const id = await trackEvent(env, { user_id, session_id, event_type, entity_type, entity_id, metadata });

	// Record seen-recently in KV for decay (24h TTL).
	const sessionKey = user_id ? `u:${user_id}` : session_id ? `s:${session_id}` : null;
	if (sessionKey && (event_type === "view" || event_type === "click")) {
		await appendRecentSeen(env, sessionKey, `${entity_type}:${entity_id}`);
	}

	// CTR: attach a click to the most recent search in this session so the
	// admin Analytics tab can compute click-through. Fire-and-forget.
	if (event_type === "click" && session_id) {
		await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/log_search_click`, {
			method: "POST",
			headers: {
				apikey: env.SUPABASE_SERVICE_KEY,
				authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				p_session_id: session_id,
				p_entity_type: entity_type,
				p_entity_id: entity_id,
			}),
		}).catch(() => void 0);
	}

	const headers: Record<string, string> = { ...(cors as Record<string, string>) };
	if (session.setCookie) headers["Set-Cookie"] = session.setCookie;
	return json({ ok: true, id, session_verified: session.verified }, 200, headers);
}

// Seen-recently helpers — rolling set of last 50 entity ids per session, 24h TTL.
async function loadRecentSeen(env: Env, key: string): Promise<Set<string>> {
	const raw = (await env.SESSION_CACHE.get(`recent:${key}`, { type: "json" })) as string[] | null;
	return new Set(raw || []);
}

async function appendRecentSeen(env: Env, key: string, entityId: string): Promise<void> {
	const k = `recent:${key}`;
	const cur = ((await env.SESSION_CACHE.get(k, { type: "json" })) as string[] | null) || [];
	const next = [entityId, ...cur.filter((x) => x !== entityId)].slice(0, 50);
	try {
		await env.SESSION_CACHE.put(k, JSON.stringify(next), { expirationTtl: 60 * 60 * 24 });
	} catch {
		/* KV quota */
	}
}

// ─────────────────────────────────────────────
// /onboarding
// ─────────────────────────────────────────────
async function handleOnboarding(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;

	const knownCheck = rejectUnknown(body, ["user_id", "home_city", "languages"], "body");
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const userIdR = validUuid(await authenticatedUserId(request, env), "user_id");
	if (!userIdR.ok) return json({ error: "Sign in required", code: "unauthorized" }, 401, cors);
	const user_id = userIdR.value;
	if (body.user_id != null && body.user_id !== user_id) {
		return json({ error: "Account mismatch", code: "forbidden" }, 403, cors);
	}

	const sanitisedArray = (v: unknown, field: string, max = 32): { ok: true; value: string[] } | { ok: false; status: number; error: string; code: string; field?: string } => {
		if (v === undefined) return { ok: true, value: [] };
		if (!Array.isArray(v)) return { ok: false, status: 400, error: `${field} must be an array`, code: "type_error", field };
		if (v.length > max) return { ok: false, status: 400, error: `${field} too long`, code: "too_long", field };
		const out: string[] = [];
		for (const item of v) {
			const r = sanitiseStoredString(item, `${field}[]`, 64);
			if (!r.ok) return r;
			out.push(r.value);
		}
		return { ok: true, value: out };
	};

	const langsR = sanitisedArray(body.languages, "languages", 8);
	if (!langsR.ok) return errorResponse(langsR, cors);
	let home_city: string | null = null;
	if (body.home_city !== undefined && body.home_city !== null) {
		const r = sanitiseStoredString(body.home_city, "home_city", 100);
		if (!r.ok) return errorResponse(r, cors);
		home_city = r.value;
	}

	// Interests are not written here: profiles.interests mirrors user_interests
	// (migration 99991798139914) and is maintained by a trigger.
	const patch = {
		location: home_city,
		languages: langsR.value.length ? langsR.value : ["en"],
	};
	const res = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?user_id=eq.${user_id}`, {
		method: "PATCH",
		headers: {
			apikey: env.SUPABASE_SERVICE_KEY,
			authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
			"Content-Type": "application/json",
			Prefer: "return=minimal",
		},
		body: JSON.stringify(patch),
	});
	if (!res.ok) return json({ error: "onboarding failed", code: "upstream_error", details: await res.text() }, 502, cors);
	return json({ ok: true }, 200, cors);
}

// ─────────────────────────────────────────────
// /similar
// ─────────────────────────────────────────────
async function handleSimilar(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const knownCheck = rejectUnknown(body, ["entity_type", "entity_id", "limit", "content_types"], "body");
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const entityTypeR = validEntityType(body.entity_type);
	if (!entityTypeR.ok) return errorResponse(entityTypeR, cors);
	const entity_type = entityTypeR.value;
	const entityIdR = validUuid(body.entity_id, "entity_id");
	if (!entityIdR.ok) return errorResponse(entityIdR, cors);
	const entity_id = entityIdR.value;
	const limitR = validInt(body.limit, "limit", { min: 1, max: 50, default: 10, clamp: true });
	if (!limitR.ok) return errorResponse(limitR, cors);
	const limit = limitR.value;
	let content_types: string[] | null = null;
	if (body.content_types !== undefined && body.content_types !== null) {
		const r = validEntityTypeArray(body.content_types, "content_types");
		if (!r.ok) return errorResponse(r, cors);
		content_types = r.value;
	}

	const includeGated = await isAuthenticatedRequest(request, env);
	const forceTypesense = new URL(request.url).searchParams.get("search_engine") === "typesense";
	const typesense = includeGated || !forceTypesense || directoryScopeRequiresLiveRead([entity_type]) || directoryScopeRequiresLiveRead(content_types)
		? null : typesenseTarget(request, env, false);
	const neighbours = typesense
		? await typesenseSimilar(env, typesense, entity_type, entity_id, content_types, limit).catch(() => [])
		: [];
	// Related neighbours via the unified search_documents knn (related_entities RPC):
	// the seed lookup + liveness filtering happen server-side, and display fields
	// are already on search_documents — so no separate seed fetch or display
	// enrichment hop is needed. Mapped back to the legacy /similar shape
	// ({ content_type, content_id, score, metadata }) so existing consumers
	// (SimilarItems, SimilarCities) are unaffected.
	const related = neighbours.length ? neighbours : await relatedEntities(env, {
		entityType: entity_type,
		entityId: entity_id,
		contentTypes: content_types,
		limit,
		// Safety layer: gated neighbours only for verified-authenticated callers.
		includeGated,
	});
	const results = related.map((r) => ({
		content_type: r.type as string,
		content_id: r.objectID as string,
		score: typeof r._score === "number" ? r._score : undefined,
		metadata: {
			title: r.title as string | undefined,
			city: r.city as string | undefined,
			country: r.country as string | undefined,
			category: r.category as string | undefined,
			slug: r.slug as string | undefined,
			image_url: (r.imageUrl as string) ?? undefined,
			// R2-mirrored copies (surfaced by related_entities since the
			// discovery-RPC optimized-image upgrade) — the client prefers these
			// over the raw image_url, which often hotlink-fails.
			optimized_url: (r.optimizedUrl as string) ?? undefined,
			thumbnail_url: (r.thumbnailUrl as string) ?? undefined,
		},
	}));
	return json({ results }, 200, neighbours.length ? { ...cors, "X-Search-Backend": "typesense" } : cors);
}

async function handleConversation(request: Request, env: Env, ctx: ExecutionContext, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	if (!env.TYPESENSE_CONVERSATION_MODEL || !env.TYPESENSE_SEMANTIC_KEY) return searchUnavailable(cors);
	const subject = await authenticatedUserId(request, env);
	if (!subject) return json({ error: "Sign in to continue", code: "auth_required" }, 401, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const known = rejectUnknown(body, ["query", "types", "conversationId"], "body");
	if (!known.ok) return errorResponse(known, cors);
	const query = validString(body.query, "query", { min: 2, max: 220 });
	if (!query.ok) return errorResponse(query, cors);
	const types = validEntityTypeArray(body.types ?? [], "types");
	if (!types.ok) return errorResponse(types, cors);
	if (directoryScopeRequiresLiveRead(types.value)) return searchUnavailable(cors);
	let conversationId: string | undefined;
	if (body.conversationId !== undefined) {
		const id = validUuid(body.conversationId, "conversationId");
		if (!id.ok) return errorResponse(id, cors);
		conversationId = id.value;
		const owner = await env.SESSION_CACHE.get(`typesense-conversation:${conversationId}`);
		if (owner !== subject) return json({ error: "Conversation expired", code: "conversation_not_found" }, 404, cors);
	}
	const started = Date.now();
	const vector = await withBudget(embed(env, query.value, {
		model: DEFAULT_EMBED_MODEL, waitUntil: (task) => ctx.waitUntil(task),
	}).catch(() => null), 1500);
	if (!vector) return searchUnavailable(cors);
	const answer = await typesenseConversation(env, query.value, vector, types.value, conversationId).catch(() => null);
	if (!answer || (conversationId && answer.conversationId !== conversationId)) return searchUnavailable(cors);
	await env.SESSION_CACHE.put(`typesense-conversation:${answer.conversationId}`, subject, { expirationTtl: 900 });
	return json({ ...answer, processingTimeMS: Date.now() - started }, 200, {
		...cors, "Cache-Control": "no-store", "X-Search-Backend": "typesense",
	});
}

// ─────────────────────────────────────────────
// helpers (local to file)
// ─────────────────────────────────────────────

const INDEX_TO_PG_TYPE: Record<string, string> = {
	venues: "venue",
	events: "event",
	cities: "city",
	countries: "country",
	news: "news",
	marketplace: "marketplace",
	personalities: "personality",
	tags: "tag",
	queer_villages: "queer_village",
	groups: "group",
	organizations: "organization",
	milestones: "milestone",
	landmarks: "landmark",
	guides: "guide",
	hotels: "hotel",
	festivals: "festival",
	cultural_nodes: "cultural_node",
};

async function loadSignal(env: Env, who: { user_id?: string; session_id?: string }) {
	const [biasItems, sig] = await Promise.all([getBiasVector(env, who), getUserSignal(env, who)]);
	return {
		biasItems,
		interests: sig?.interests ?? [],
		languages: sig?.languages ?? [],
		home_city: sig?.home_city ?? null,
		recent_cities: sig?.recent_cities ?? [],
		recent_tags: sig?.recent_tags ?? [],
	};
}

function computeBias(items: { embedding: number[]; event_type: string; age_days: number }[] | null): number[] | null {
	if (!items || items.length === 0) return null;
	const w = (t: string) =>
		({ click: 1, view: 0.3, save: 3, favorite: 3, book: 5, attend: 5, dismiss: -1 }[t] ?? 0.5);
	const wsum: number[] = new Array(items[0].embedding.length).fill(0);
	let norm = 0;
	for (const it of items) {
		const weight = w(it.event_type) * Math.exp(-it.age_days / 14);
		norm += Math.abs(weight);
		for (let i = 0; i < it.embedding.length; i++) wsum[i] += weight * it.embedding[i];
	}
	if (norm === 0) return null;
	for (let i = 0; i < wsum.length; i++) wsum[i] /= norm;
	return l2Normalize(wsum);
}

function blendVectors(a: number[], b: number[], alpha: number): number[] {
	const out = new Array(a.length);
	for (let i = 0; i < a.length; i++) out[i] = alpha * a[i] + (1 - alpha) * b[i];
	return l2Normalize(out);
}

function l2Normalize(v: number[]): number[] {
	let s = 0;
	for (const x of v) s += x * x;
	s = Math.sqrt(s) || 1;
	return v.map((x) => x / s);
}

function searchUnavailable(cors: HeadersInit, city?: string): Response {
	return json({ error: "Search is temporarily unavailable", code: "search_unavailable" }, 503,
		city ? { ...Object.fromEntries(new Headers(cors)), [CITY_RETRY_HEADER]: city } : cors);
}

/** True when the filters alone can drive a browse (no keyword needed). */
function hasBrowseFilters(f: ValidatedFilters): boolean {
	return !!(
		f.type ||
		f.types?.length ||
		(f.tags && f.tags.length) ||
		f.categories?.length ||
		f.cluster_ids?.length ||
		(f.target_groups && f.target_groups.length) ||
		f.city ||
		f.country ||
		f.location ||
		f.featured ||
		typeof f.is_free === "boolean" ||
		(typeof f.lat === "number" && typeof f.lng === "number") ||
		f.date_from ||
		f.date_to ||
		typeof f.price_min === "number" ||
		typeof f.price_max === "number"
	);
}

function reorderFacets(
	dist: Record<string, Record<string, number>>,
	recentTags: string[],
	interests: string[],
): Record<string, Array<{ value: string; count: number }>> {
	const prio = new Set([...recentTags, ...interests].filter(Boolean));
	const out: Record<string, Array<{ value: string; count: number }>> = {};
	for (const [facet, values] of Object.entries(dist || {})) {
		const entries = Object.entries(values).map(([value, count]) => ({ value, count }));
		entries.sort((a, b) => {
			const ap = prio.has(a.value) ? 1 : 0;
			const bp = prio.has(b.value) ? 1 : 0;
			if (ap !== bp) return bp - ap;
			return b.count - a.count;
		});
		out[facet] = entries;
	}
	return out;
}

// ─────────────────────────────────────────────
// /autocomplete — fast prefix/typo suggestions across entity types
// ─────────────────────────────────────────────
async function handleAutocomplete(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const knownCheck = rejectUnknown(body, ["query", "limit", "types"], "body");
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const queryR = validString(body.query, "query", { min: MIN_QUERY_LEN, max: MAX_QUERY_LEN });
	if (!queryR.ok) return errorResponse(queryR, cors);
	const q = queryR.value;

	const limitR = validInt(body.limit, "limit", { min: 1, max: 20, default: 6, clamp: true });
	if (!limitR.ok) return errorResponse(limitR, cors);
	const limit = limitR.value;

	let indexes: string[];
	if (body.types !== undefined) {
		const r = validEntityTypeArray(body.types, "types");
		if (!r.ok) return errorResponse(r, cors);
		indexes = [...new Set(r.value.map((t) => INDEX_MAP[t]).filter((t) => ALL_INDEXES.includes(t)))];
		if (indexes.length === 0) {
			// All requested types were unknown — return empty rather than
			// silently widening (which would mask the caller's bug).
			return json({ suggestions: [] }, 200, cors);
		}
	} else {
		// Default to a broad set so the typeahead surfaces all content types,
		// not just venues. Diversified round-robin below keeps any one type from
		// monopolising the slots.
		indexes = ALL_INDEXES;
	}

	const pgTypes = indexes.map((i) => INDEX_TO_PG_TYPE[i]).filter(Boolean) as string[];
	// Safety layer: surface gated suggestions only to verified-authenticated callers.
	const autocompleteAuthed = await isAuthenticatedRequest(request, env);
	const typesense = typesenseTarget(request, env, autocompleteAuthed);
	const algolia = pilotKey(request, env);
	const backend = typesense ? "typesense" : "algolia";
	if (!directoryScopeRequiresLiveRead(pgTypes) && (typesense || algolia)) {
		const suggestions = await (typesense
			? typesenseAutocomplete(env, typesense, q, pgTypes, limit)
			: algoliaAutocomplete(env, algolia!, q, pgTypes, limit)).catch((error: Error) => {
			console.warn(`${backend} pilot autocomplete`, error.message);
			return [];
		});
		if (suggestions.length) return json({ suggestions }, 200, { ...cors, "X-Search-Backend": backend });
	}
	const started = Date.now();
	try {
		const suggestions = await pgAutocomplete(env, q, pgTypes.length ? pgTypes : null, limit, autocompleteAuthed);
		return json({ suggestions: suggestions.slice(0, limit) }, 200, cors);
	} catch (error) {
		const timedOut = error === "pg-rpc-timeout";
		console.warn({
			event: "autocomplete_rpc_failed",
			rayId: request.headers.get("cf-ray"),
			rpcMs: Date.now() - started,
			reason: timedOut ? "timeout" : "upstream_error",
		});
		return json({ error: "Autocomplete temporarily unavailable", code: "autocomplete_unavailable" }, 503, cors);
	}
}

// ─────────────────────────────────────────────
// /recommendations — personalized, popularity-aware zero-query discovery feed
// (get_recommendations RPC). Bias vector is derived from tracked engagement
// (no embed round-trip). Read-only; degrades to [] on backend error.
// ─────────────────────────────────────────────
async function handleRecommendations(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const started = Date.now();
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const knownCheck = rejectUnknown(
		body,
		["types", "city", "lat", "lng", "radius", "exclude_ids", "user_id", "session_id", "limit"],
		"body",
	);
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	let pgTypes: string[] | null = null;
	if (body.types !== undefined) {
		const r = validEntityTypeArray(body.types, "types");
		if (!r.ok) return errorResponse(r, cors);
		const mapped = r.value.map((t) => INDEX_TO_PG_TYPE[INDEX_MAP[t] || t] || t).filter(Boolean);
		pgTypes = mapped.length ? Array.from(new Set(mapped)) : null;
	}

	let city: string | null = null;
	if (body.city !== undefined && body.city !== null) {
		const r = validString(body.city, "city", { max: 100 });
		if (!r.ok) return errorResponse(r, cors);
		city = r.value;
	}

	const limitR = validInt(body.limit, "limit", { min: 1, max: 50, default: 20, clamp: true });
	if (!limitR.ok) return errorResponse(limitR, cors);
	const limit = limitR.value;

	const lat = typeof body.lat === "number" ? body.lat : null;
	const lng = typeof body.lng === "number" ? body.lng : null;
	const radius = typeof body.radius === "number" ? body.radius : null;
	const [subject, session_id] = await Promise.all([
		authenticatedUserId(request, env), verifiedSessionId(request, env),
	]);
	const user_id = subject ?? undefined;

	let excludeIds: string[] | null = null;
	if (Array.isArray(body.exclude_ids)) {
		const ids = body.exclude_ids.filter((x): x is string => typeof x === "string").slice(0, 100);
		excludeIds = ids.length ? ids : null;
	}

	// Bias vector from tracked engagement — computed Worker-side (no embed call).
	const signal = await loadSignal(env, { user_id, session_id });
	const biasVec = computeBias(signal.biasItems);

	const recommendations = await getRecommendations(env, {
		biasVec,
		contentTypes: pgTypes,
		city,
		lat,
		lng,
		radiusKm: radius,
		excludeIds,
		limit,
		// Safety layer: gated recommendations only for verified-authenticated callers.
		includeGated: !!subject,
	});

	return json(
		{ recommendations, count: recommendations.length, processingTimeMS: Date.now() - started },
		200,
		cors,
	);
}

// ─────────────────────────────────────────────
// /trending — popular by type in the last N days, lightly personalized
// ─────────────────────────────────────────────
async function handleTrending(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const knownCheck = rejectUnknown(body, ["types", "city", "limit", "user_id", "session_id"], "body");
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const TRENDING_DEFAULT_TYPES = ["venue", "event"] as const;
	let types: string[];
	if (body.types === undefined) {
		types = [...TRENDING_DEFAULT_TYPES];
	} else {
		const r = validEntityTypeArray(body.types, "types");
		if (!r.ok) return errorResponse(r, cors);
		// Empty array means "all types" — historically returned 0, which surprised callers (bug #17).
		types = r.value.length ? r.value : [...TRENDING_DEFAULT_TYPES];
	}

	let city: string | null = null;
	if (body.city !== undefined && body.city !== null) {
		const r = validString(body.city, "city", { max: 100 });
		if (!r.ok) return errorResponse(r, cors);
		city = r.value;
	}

	const limitR = validInt(body.limit, "limit", { min: 1, max: 50, default: 10, clamp: true });
	if (!limitR.ok) return errorResponse(limitR, cors);
	const limit = limitR.value;

	const [subject, session_id] = await Promise.all([
		authenticatedUserId(request, env), verifiedSessionId(request, env),
	]);
	const user_id = subject ?? undefined;

	// Bug #9: edge cache. Trending only changes meaningfully every few minutes
	// and the underlying RPC is the slowest endpoint per p95 (~1-3s). Cache
	// keyed by (types, city, limit). Personalised responses bypass the cache.
	const isPersonal = !!(user_id || session_id);
	const cacheKey = isPersonal
		? null
		: new Request(
			`https://search.queer.guide/_cache/trending?t=${types.slice().sort().join(",")}&c=${encodeURIComponent(city ?? "")}&l=${limit}`,
		);
	const cache = (caches as unknown as { default: Cache }).default;
	if (cacheKey) {
		const cached = await cache.match(cacheKey).catch(() => null);
		if (cached) {
			// Re-attach CORS — Cloudflare's edge cache doesn't store/replay
			// per-origin headers in a useful way for us.
			const body = await cached.text();
			return new Response(body, {
				status: 200,
				headers: { ...cors, "Content-Type": "application/json", "X-Cache": "HIT" },
			});
		}
	}

	const url = `${env.SUPABASE_URL}/rest/v1/rpc/get_trending_entities`;
	const res = await fetch(url, {
		method: "POST",
		headers: {
			apikey: env.SUPABASE_SERVICE_KEY,
			authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ p_types: types, p_city: city, p_limit: limit }),
	});
	if (!res.ok) {
		// Fallback: popular view only.
		const pop = await popularEntities(env, types, limit);
		return json({ trending: pop }, 200, cors);
	}
	const list = (await res.json()) as Array<{ city?: string; score?: number; [k: string]: unknown }>;

	// Soft personalization: if we have signal, boost items in user cities / interests.
	if (isPersonal) {
		const sig = await getUserSignal(env, { user_id, session_id });
		const citySet = new Set(
			[sig?.home_city, ...(sig?.recent_cities || [])]
				.filter((x): x is string => Boolean(x))
				.map((x) => x.toLowerCase()),
		);
		list.sort((a, b) => {
			const ab = citySet.has((a.city || "").toLowerCase()) ? 1 : 0;
			const bb = citySet.has((b.city || "").toLowerCase()) ? 1 : 0;
			if (ab !== bb) return bb - ab;
			return (b.score || 0) - (a.score || 0);
		});
	}

	const payload = JSON.stringify({ trending: list.slice(0, limit) });
	if (cacheKey) {
		// 5-minute TTL. Stale-while-revalidate gives us 1 minute of grace.
		const cacheable = new Response(payload, {
			status: 200,
			headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300, stale-while-revalidate=60" },
		});
		// Don't await — fire and forget so the user doesn't pay for the cache write.
		(globalThis as unknown as { ctx?: ExecutionContext }).ctx?.waitUntil?.(cache.put(cacheKey, cacheable.clone()));
		await cache.put(cacheKey, cacheable).catch(() => void 0);
	}
	return new Response(payload, {
		status: 200,
		headers: { ...cors, "Content-Type": "application/json", "X-Cache": "MISS" },
	});
}

// ─────────────────────────────────────────────
// /feedback — explicit thumbs up/down on a result
// ─────────────────────────────────────────────
async function handleFeedback(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	if (request.method !== "POST") return json({ error: "method", code: "method_not_allowed" }, 405, cors);
	const parsed = await parseJsonBody<Record<string, unknown>>(request);
	if (!parsed.ok) return errorResponse(parsed, cors);
	const body = parsed.value;
	const knownCheck = rejectUnknown(body, ["user_id", "session_id", "query", "entity_type", "entity_id", "vote"], "body");
	if (!knownCheck.ok) return errorResponse(knownCheck, cors);

	const entityTypeR = validEntityType(body.entity_type);
	if (!entityTypeR.ok) return errorResponse(entityTypeR, cors);
	const entityIdR = validUuid(body.entity_id, "entity_id");
	if (!entityIdR.ok) return errorResponse(entityIdR, cors);
	if (body.vote !== "up" && body.vote !== "down") {
		return errorResponse({ ok: false, status: 400, error: "vote must be 'up' or 'down'", code: "invalid_enum", field: "vote" }, cors);
	}
	let query: string | undefined;
	if (body.query !== undefined && body.query !== null) {
		const r = sanitiseStoredString(body.query, "query", MAX_QUERY_LEN);
		if (!r.ok) return errorResponse(r, cors);
		query = r.value;
	}
	const session = await resolveSession(request, env);

	const user_id = (await authenticatedUserId(request, env)) ?? undefined;
	const event_type = body.vote === "up" ? "save" : "dismiss";
	await trackEvent(env, {
		user_id,
		session_id: session.sid,
		event_type,
		entity_type: entityTypeR.value,
		entity_id: entityIdR.value,
		metadata: { source: "feedback", ...(query ? { query } : {}) },
	});
	const headers: Record<string, string> = { ...(cors as Record<string, string>) };
	if (session.setCookie) headers["Set-Cookie"] = session.setCookie;
	return json({ ok: true, session_verified: session.verified }, 200, headers);
}

// ─────────────────────────────────────────────
// /admin/analytics — top queries, zero-hit queries (token-gated)
// ─────────────────────────────────────────────
async function handleAnalytics(request: Request, env: Env, cors: HeadersInit): Promise<Response> {
	const adminTok = request.headers.get("X-Admin-Token");
	if (!timingSafeEqual(adminTok, env.ADMIN_TOKEN)) return json({ error: "unauthorized" }, 401, cors);

	const [top, zero] = await Promise.all([
		fetch(`${env.SUPABASE_URL}/rest/v1/v_top_queries?select=*&limit=50`, {
			headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
		}).then((r) => r.json()),
		fetch(`${env.SUPABASE_URL}/rest/v1/v_zero_hit_queries?select=*&limit=50`, {
			headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
		}).then((r) => r.json()),
	]);

	return json({ top_queries: top, zero_hit: zero }, 200, cors);
}

// ─────────────────────────────────────────────
// Rate limit — sliding 1m window, per-IP, per-endpoint quota.
//
// Bug #13: 50 concurrent requests from one IP all returned 200, because the
// previous limit was a single 60/min/IP bucket shared across every endpoint.
// /track and /onboarding deserve much tighter caps because they write
// state — and a runaway autocomplete loop shouldn't drain the budget for
// /search.
//
// /health bypasses entirely (uptime probes).
// ─────────────────────────────────────────────
const RATE_LIMITS: Record<string, number> = {
	"/": 60,
	"/search": 60,
	"/autocomplete": 120, // typed every keystroke; needs a wider lane
	"/trending": 60,
	"/recommendations": 60,
	"/similar": 60,
	"/conversation": 6,
	"/feedback": 30,
	"/track": 60,
	"/onboarding": 10,
	"/admin/analytics": 30,
};
const RATE_LIMIT_DEFAULT = 60;

async function rateLimit(env: Env, request: Request): Promise<{ ok: boolean; retryAfter: number; limit: number; remaining: number; reset: number }> {
	const ip = request.headers.get("CF-Connecting-IP") || "anon";
	const path = new URL(request.url).pathname;
	const limit = RATE_LIMITS[path] ?? RATE_LIMIT_DEFAULT;
	const nowSec = Math.floor(Date.now() / 1000);
	const nowMin = Math.floor(nowSec / 60);
	const key = `rl:${path}:${ip}:${nowMin}`;
	const cur = Number((await env.SESSION_CACHE.get(key)) ?? 0);
	const reset = 60 - (nowSec % 60);
	if (cur >= limit) return { ok: false, retryAfter: reset, limit, remaining: 0, reset };
	// Fire and forget increment. Lossy under contention but fine for rate limit.
	env.SESSION_CACHE.put(key, String(cur + 1), { expirationTtl: 120 }).catch(() => void 0);
	return { ok: true, retryAfter: 0, limit, remaining: Math.max(0, limit - cur - 1), reset };
}
