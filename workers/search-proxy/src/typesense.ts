import { directoryScopeRequiresLiveRead } from "./directorySearch";
import type { Env } from "./index";
import { GROUP_TYPES } from "./grouping";
import type { ValidatedFilters } from "./validation";
import { dropUnavailableHits, formatPilotSearch, pilotHit, PILOT_FACETS, readPilotKey, supportsPilotFilters, validatePilotHitIds, type PilotRecord, type PilotResult } from "./pilotSearch";
import { structuredCountries, structuredFacets, structuredFilters, structuredSort, structuredSynonyms, structuredWeights } from "./typesenseStructured";

export const PUBLIC_COLLECTION = "queer_guide_public_v1";
export const SEMANTIC_COLLECTION = "queer_guide_semantic_v1";
const PILOT_COLLECTION = "queer_guide_search_pilot";

interface TypesenseTarget {
	key: string;
	collection: string;
	tuned?: boolean;
	structured?: boolean;
	/** Verified member: may see gated rows. */
	member?: boolean;
	/** Anonymous caller on an index that holds gated rows: filter them out in Typesense. */
	excludeGated?: boolean;
}

interface TypesenseResult {
	found: number;
	hits?: TypesenseHit[];
	grouped_hits?: { hits: TypesenseHit[] }[];
	facet_counts?: {
		field_name: string;
		counts: { value: string; count: number }[];
		stats?: { min?: number; max?: number };
	}[];
}

interface TypesenseHit {
	document: TypesenseDocument & { [PUBLIC_COLLECTION]?: TypesenseDocument };
	geo_distance_meters?: { search_geo?: number };
	vector_distance?: number;
	highlight?: Record<string, { snippet?: string } | undefined>;
}

// Highlight markers. Control characters rather than <mark>: Typesense does not
// escape the document text around its tags, so HTML tags here would make every
// title an injection vector. The client splits on these and renders <mark>.
export const HL_START = "\u0001";
export const HL_END = "\u0002";

function highlightOf(hit: TypesenseHit): { title?: string; snippet?: string } | undefined {
	const title = hit.highlight?.title?.snippet;
	const snippet = hit.highlight?.description?.snippet;
	const marked = (text?: string) => (text && text.includes(HL_START) ? text : undefined);
	const out = Object.fromEntries(Object.entries({ title: marked(title), snippet: marked(snippet) }).filter(([, v]) => v));
	return Object.keys(out).length ? out : undefined;
}
type TypesenseDocument = Omit<PilotRecord, "objectID"> & { id: string; entityId: string };

export function typesenseTarget(request: Request, env: Env, authenticated: boolean): TypesenseTarget | null {
	if (!env.TYPESENSE_NAS) return null;
	const engine = new URL(request.url).searchParams.get("search_engine");
	const gatedIndexed = env.TYPESENSE_GATED_FIELD === "1";
	const shared = {
		collection: PUBLIC_COLLECTION,
		...(env.TYPESENSE_RANKING_MODE === "tuned" ? { tuned: true } : {}),
		...(env.TYPESENSE_STRUCTURED_SEARCH === "1" ? { structured: true } : {}),
	};
	// Members move to Typesense only once the index carries gated rows. Before
	// that they stay on Postgres, which is the only backend that has them.
	if (authenticated && gatedIndexed && env.TYPESENSE_MEMBER_KEY && engine !== "postgres" && engine !== "algolia") {
		return { key: env.TYPESENSE_MEMBER_KEY, ...shared, member: true };
	}
	if (env.TYPESENSE_PUBLIC_KEY && (engine === "typesense" || (!engine && !authenticated))) {
		return { key: env.TYPESENSE_PUBLIC_KEY, ...shared, ...(gatedIndexed ? { excludeGated: true } : {}) };
	}
	const pilotKey = engine === "typesense" ? readPilotKey(env.TYPESENSE_PILOT) : null;
	return pilotKey ? { key: pilotKey, collection: PILOT_COLLECTION } : null;
}

function exact(field: string, values: string[] = []): string | null {
	if (values.some((value) => value.includes("`"))) throw new Error("Unsupported Typesense filter value");
	return values.length ? `${field}:=[${values.map((value) => `\`${value}\``).join(",")}]` : null;
}

function cityBoost(match: string, tuned?: boolean): string {
	return tuned
		? `_eval([(${match} && city_population:>=1000000):3,(${match} && city_population:>=100000):2,(${match}):1]):desc,`
		: `_eval(${match}):desc,`;
}

function params(query: string, types: string[], filters: ValidatedFilters, limit: number, page: number, target: TypesenseTarget, autocomplete = false) {
	const { tuned, structured } = target;
	const city = filters.city || filters.location;
	const cityKey = query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
	const cityPrefix = autocomplete && /^[\p{L}\p{N}]+$/u.test(cityKey);
	let boost = "";
	if (cityPrefix) {
		boost = cityBoost(`city_key:=${cityKey}*`, tuned);
	} else if (tuned && !autocomplete && /\b(?:bars?|saunas?|bookshops?|bookstores?)(?:\s+(?:in|near)\s+.+)?$/iu.test(query)
		&& !/\b(?:news|history|rights|laws|project)\b/iu.test(query)) {
		boost = "_eval(type:=venue):desc,";
	} else if (/^[\p{L}\p{N} -]+$/u.test(cityKey)) {
		boost = cityBoost(`city_key:=\`${cityKey}\``, tuned);
	}
	const relevance = `${boost}_text_match:desc,is_featured:desc`;
	return {
		q: query,
		query_by: autocomplete ? "title,city_key" : "title,city_key,city,country,category,tags,description",
		query_by_weights: autocomplete ? "8,8" : structured && tuned ? structuredWeights(types) : "8,8,4,2,2,2,1",
		...(structured && tuned && !autocomplete && query !== "*" ? { synonym_sets: structuredSynonyms(types) } : {}),
		sort_by: structured ? structuredSort(filters, relevance) : relevance,
		...(tuned && cityPrefix && cityKey.length <= 4 ? { max_candidates: 32 } : {}),
		prefix: autocomplete,
		drop_tokens_threshold: 0,
		highlight_fields: autocomplete ? "title" : "title,description",
		highlight_start_tag: HL_START,
		highlight_end_tag: HL_END,
		highlight_affix_num_tokens: 8,
		snippet_threshold: 30,
		enable_highlight_v1: false,
		per_page: limit,
		page: page + 1,
		exclude_fields: "embedding,search_distinct",
		...(structured && filters.distinct ? { group_by: "search_distinct", group_limit: 1 } : {}),
		filter_by: [
			exact("type", types),
			exact("city", city ? [city] : []),
			exact("country", filters.country && structured ? structuredCountries(filters.country) : filters.country ? [filters.country] : []),
			exact("category", filters.categories),
			structured ? exact("tags", filters.tags) : null,
			exact("target_groups", filters.target_groups),
			filters.featured ? "is_featured:=true" : null,
			filters.is_free === undefined ? null : `is_free:=${filters.is_free}`,
			`event_active_until:>=${Math.floor(Date.now() / 1000) - 86400}`,
			// `!=true`, not `:=false`: a document synced before the field existed
			// has no value and must stay visible. setup-typesense-members.mjs
			// checks that Typesense treats a missing value this way.
			target.excludeGated ? "safety_gated:!=true" : null,
			...(structured ? structuredFilters(filters) : []),
		].filter(Boolean).join(" && "),
	};
}

interface SearchOptions {
	/** Indexes of searches whose failure must not fail the request (stats, facet queries). */
	optional?: number[];
	/** Drop stale hits instead of discarding the response (search page). */
	lenient?: boolean;
}

async function search(env: Env, target: TypesenseTarget, searches: Record<string, unknown>[], options: SearchOptions = {}): Promise<PilotResult[]> {
	if (!env.TYPESENSE_NAS) throw new Error("Typesense NAS binding unavailable");
	const response = await env.TYPESENSE_NAS.fetch("http://qg-typesense.internal:8108/multi_search", {
		method: "POST",
		headers: { "content-type": "application/json", "x-typesense-api-key": target.key },
		body: JSON.stringify({ searches: searches.map((params) => ({ collection: target.collection, ...params })) }),
		signal: AbortSignal.timeout(searches.length > 1 ? 3000 : 1100),
	});
	if (!response.ok) throw new Error(`Typesense HTTP ${response.status}`);
	const { results } = await response.json<{ results?: TypesenseResult[] }>();
	const optional = new Set(options.optional ?? []);
	const valid = (result: TypesenseResult) =>
		(Array.isArray(result.hits) || Array.isArray(result.grouped_hits)) && Number.isInteger(result.found);
	if (results?.length !== searches.length || results.some((result, index) => !optional.has(index) && !valid(result))) {
		throw new Error("Invalid Typesense search response");
	}
	const mapped = results.map((result) => valid(result) ? {
		hits: (result.hits ?? result.grouped_hits?.flatMap((group) => group.hits) ?? [])
			.map((hit) => {
				const { document, geo_distance_meters, vector_distance } = hit;
				const publicDocument = document[PUBLIC_COLLECTION] ?? document;
				const highlight = highlightOf(hit);
				return {
					...publicDocument,
					objectID: publicDocument.id,
					...(geo_distance_meters?.search_geo !== undefined ? { _distance_m: geo_distance_meters.search_geo } : {}),
					...(vector_distance !== undefined ? { _score: 1 - vector_distance } : {}),
					...(highlight ? { _highlight: highlight } : {}),
				};
			}),
		nbHits: result.found,
		facets: Object.fromEntries((result.facet_counts ?? []).map(({ field_name, counts }) => [
			field_name, Object.fromEntries(counts.map(({ value, count }) => [value, count])),
		])),
		stats: Object.fromEntries((result.facet_counts ?? []).flatMap(({ field_name, stats }) =>
			Number.isFinite(stats?.min) && Number.isFinite(stats?.max)
				? [[field_name, { min: stats!.min!, max: stats!.max! }]] : [])),
	} : { hits: [], nbHits: 0, failed: true });
	if (options.lenient) await dropUnavailableHits(env, mapped, !!target.member);
	else await validatePilotHitIds(env, mapped, !!target.member);
	return mapped;
}

// Scopes whose cards show a price or a date; their range facets read these stats.
const RANGE_SCOPES = new Set(["event", "marketplace", "hotel", "festival"]);
const RANGE_FIELDS = "search_price_low,search_price_high,search_start";

function rangeStats(stats?: Record<string, { min: number; max: number }>) {
	if (!stats) return undefined;
	const low = stats.search_price_low, high = stats.search_price_high, start = stats.search_start;
	const out: Record<string, { min: number; max: number }> = {};
	if (low || high) out.price = { min: (low ?? high)!.min, max: (high ?? low)!.max };
	if (start) out.date = { min: start.min, max: start.max };
	return out;
}

export async function typesenseSearch(
	env: Env, target: TypesenseTarget, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
): ReturnType<typeof structuredOrPlain> {
	try {
		return await structuredOrPlain(env, target, query, types, filters, hitsPerPage, page, grouped, perType);
	} catch (error) {
		// Structured mode reads fields and synonym sets the collection must
		// declare. If Typesense rejects the request (HTTP 4xx), answer with the
		// plain Typesense query when it can express the same filters, rather
		// than falling to the much slower Postgres path. Timeouts are not retried.
		const rejected = error instanceof Error && /^Typesense HTTP 4\d\d/.test(error.message);
		if (!target.structured || !rejected || query === "*" || !supportsPilotFilters(filters, hitsPerPage, page)) throw error;
		console.warn("typesense structured search rejected; retrying plain", error.message);
		return structuredOrPlain(env, { ...target, structured: false }, query, types, filters, hitsPerPage, page, grouped, perType);
	}
}

async function structuredOrPlain(
	env: Env, target: TypesenseTarget, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
) {
	const groupTypes = grouped ? GROUP_TYPES.filter((type) => !types.length || types.includes(type)) : [];
	const defaultFacets = PILOT_FACETS.join(",");
	const facets = target.structured ? structuredFacets(types, defaultFacets) : defaultFacets;
	const categoryOptions = target.structured && filters.categories?.length && facets.split(",").includes("category");
	// Range bounds ignore the reader's own price/date filter, or the slider
	// would shrink to the current selection.
	const wantStats = target.structured && !grouped && types.length === 1 && RANGE_SCOPES.has(types[0]);
	const searches = [
		{ ...params(query, types, filters, hitsPerPage, grouped ? 0 : page, target), facet_by: facets },
		...groupTypes.map((type) => params(query, [type], filters, perType, 0, target)),
		...(categoryOptions ? [{
			...params(query, types, { ...filters, categories: undefined }, 1, 0, target), facet_by: "category",
		}] : []),
		...(wantStats ? [{
			...params(query, types, { ...filters, price_min: undefined, price_max: undefined, date_from: undefined, date_to: undefined }, 0, 0, target),
			facet_by: RANGE_FIELDS, highlight_fields: "none",
		}] : []),
	];
	const results = await search(env, target, searches, {
		lenient: true, optional: wantStats ? [searches.length - 1] : [],
	});
	const stats = wantStats ? rangeStats(results.pop()?.stats) : undefined;
	if (categoryOptions) {
		const options = results.pop()?.facets?.category;
		if (options && results[0].facets) results[0].facets.category_options = options;
	}
	results[0].stats = stats;
	return formatPilotSearch(results, "typesense", query, hitsPerPage, page, grouped ? groupTypes : null, perType,
		target.structured && (query === "*" || !!filters.bounds || !!filters.distinct));
}

export const FACET_QUERY_FIELDS = ["tags", "city", "category", "country", "target_groups"] as const;

/** Values of one facet that start with `prefix`, for the "search within" box on a long facet list. */
export async function typesenseFacetQuery(
	env: Env, target: TypesenseTarget, query: string, types: string[], filters: ValidatedFilters,
	field: (typeof FACET_QUERY_FIELDS)[number], prefix: string,
): Promise<Record<string, number>> {
	const own = field === "city" ? { city: undefined, location: undefined }
		: field === "country" ? { country: undefined }
		: field === "category" ? { categories: undefined }
		: { [field]: undefined };
	const [result] = await search(env, target, [{
		...params(query, types, { ...filters, ...own }, 0, 0, target),
		facet_by: field, facet_query: `${field}:${prefix.replace(/[`,]/g, " ")}`, max_facet_values: 30,
		highlight_fields: "none",
	}], { lenient: true });
	return result.facets?.[field] ?? {};
}

export async function typesenseAutocomplete(env: Env, target: TypesenseTarget, query: string, types: string[], limit: number) {
	if (query === "*") return [];
	const [result] = await search(env, target, [params(query, types, {}, limit, 0, target, true)]);
	return result.hits.map((record) => ({ ...pilotHit(record, "typesense"), title_formatted: null }));
}

const publicJoinFields = `$${PUBLIC_COLLECTION}(id,entityId,type,title,description,city,country,category,slug,imageUrl)`;

export async function typesenseHybrid(
	env: Env, target: TypesenseTarget, query: string, types: string[], filters: ValidatedFilters,
	limit: number, embedding: number[],
) {
	if (!env.TYPESENSE_SEMANTIC_KEY || !target.structured || embedding.length !== 1024 || !embedding.every(Number.isFinite)) return null;
	const lexical = params(query, types, filters, limit, 0, target);
	const scope = types.length === 1 ? types[0] : undefined;
	const editorial = scope === "news" || scope === "milestone" || scope === "guide";
	const alpha = editorial ? 0.4 : 0.25;
	const distance = editorial ? 0.66 : scope === "venue" ? 0.48 : 0.55;
	const candidateCount = limit * 2;
	const [keywords, semantic] = await search(env, { ...target, key: env.TYPESENSE_SEMANTIC_KEY }, [
		{ ...lexical, facet_by: structuredFacets(types, PILOT_FACETS.join(",")) },
		{
			collection: SEMANTIC_COLLECTION,
			q: query,
			query_by: "title",
			filter_by: `$${PUBLIC_COLLECTION}(${lexical.filter_by})`,
			include_fields: publicJoinFields,
			exclude_fields: "embedding",
			per_page: candidateCount,
			vector_query: `embedding:([${embedding.join(",")}],k:${Math.max(30, candidateCount)},alpha:${alpha},distance_threshold:${distance},ef:64)`,
		},
	]);
	// Keep the complete lexical result and facets. Semantic matches can add
	// candidates even when their titles share no words with the query.
	const keywordIds = new Set(keywords.hits.map(({ objectID }) => objectID));
	const labels = new Set(keywords.hits.map(recordLabel));
	const relatedHits = semantic.hits.filter((hit) => {
		const label = recordLabel(hit);
		if (keywordIds.has(hit.objectID) || labels.has(label)) return false;
		labels.add(label);
		return true;
	}).slice(0, limit);
	const formatted = formatPilotSearch([keywords], "typesense", query, limit, 0, null, limit, true);
	return formatted && { ...formatted, relatedHits: relatedHits.map((hit) => pilotHit(hit, "typesense")), searchMode: "hybrid" };
}

function recordLabel(record: PilotRecord): string {
	return JSON.stringify([record.type, record.title, record.city, record.country]).normalize("NFC").toLowerCase();
}

export async function typesenseSimilar(
	env: Env, target: TypesenseTarget, type: string, entityId: string, types: string[] | null, limit: number,
): Promise<Record<string, unknown>[]> {
	if (!env.TYPESENSE_SEMANTIC_KEY || target.collection !== PUBLIC_COLLECTION) return [];
	const objectID = `${type}:${entityId}`;
	await validatePilotHitIds(env, [{ hits: [{ objectID, entityId }], nbHits: 1 }]);
	const conditions = [
		exact("type", types ?? []),
		`event_active_until:>=${Math.floor(Date.now() / 1000) - 86400}`,
	].filter(Boolean).join(" && ");
	const [result] = await search(env, { ...target, key: env.TYPESENSE_SEMANTIC_KEY }, [{
		collection: SEMANTIC_COLLECTION,
		q: "*",
		filter_by: `$${PUBLIC_COLLECTION}(${conditions})`,
		include_fields: publicJoinFields,
		exclude_fields: "embedding",
		per_page: limit,
		vector_query: `embedding:([],id:${type}-${entityId},k:${limit},ef:64)`,
	}]);
	return result.hits.map((record) => ({ ...record, objectID: record.entityId }));
}

export async function typesenseConversation(
	env: Env, query: string, embedding: number[], types: string[], conversationId?: string,
) {
	if (directoryScopeRequiresLiveRead(types) || !env.TYPESENSE_NAS || !env.TYPESENSE_SEMANTIC_KEY || !env.TYPESENSE_CONVERSATION_MODEL
		|| embedding.length !== 1024 || !embedding.every(Number.isFinite)) return null;
	const key = env.TYPESENSE_SEMANTIC_KEY;
	const conditions = [exact("type", types), `event_active_until:>=${Math.floor(Date.now() / 1000) - 86400}`].filter(Boolean).join(" && ");
	const candidate = {
		collection: SEMANTIC_COLLECTION,
		vector_query: `embedding:([${embedding.join(",")}],k:20,ef:64)`,
		include_fields: publicJoinFields,
		exclude_fields: "embedding",
		filter_by: `$${PUBLIC_COLLECTION}(${conditions})`,
		per_page: 6,
	};
	const [results] = await search(env, { key, collection: SEMANTIC_COLLECTION }, [{ ...candidate, q: "*" }]);
	if (!results.hits.length || results.hits.some((hit) => typeof hit.type !== "string" || directoryScopeRequiresLiveRead([hit.type]))) return null;
	// The candidate lookup validates IDs with Postgres. The model can retrieve
	// only those public records and receives neither vectors nor user identifiers.
	const ids = exact("document_id", results.hits.map(({ objectID }) => objectID));
	const url = new URL("http://qg-typesense.internal:8108/multi_search");
	url.search = new URLSearchParams({
		q: query, conversation: "true", conversation_model_id: env.TYPESENSE_CONVERSATION_MODEL,
		...(conversationId ? { conversation_id: conversationId } : {}),
	}).toString();
	const response = await env.TYPESENSE_NAS.fetch(url.toString(), {
		method: "POST",
		headers: { "content-type": "application/json", "x-typesense-api-key": key },
		body: JSON.stringify({ searches: [{ ...candidate, query_by: "title",
			filter_by: `${ids} && ${candidate.filter_by}`, per_page: 4 }] }),
		signal: AbortSignal.timeout(11000),
	});
	if (!response.ok) throw new Error(`Typesense conversation HTTP ${response.status}`);
	const { conversation, results: returned } = await response.json<{
		conversation?: { answer?: string; conversation_id?: string };
		results?: TypesenseResult[];
	}>();
	if (!conversation?.answer || !conversation.conversation_id || !returned?.[0]?.hits?.length) return null;
	const byId = new Map(results.hits.map((hit) => [hit.objectID, hit]));
	const found = returned[0].hits.flatMap(({ document }) => {
		const id = document[PUBLIC_COLLECTION]?.id;
		const hit = id && byId.get(id);
		return hit ? [hit] : [];
	});
	if (found.length !== returned[0].hits.length) return null;
	await validatePilotHitIds(env, [{ hits: found, nbHits: found.length }]);
	return {
		answer: conversation.answer,
		conversationId: conversation.conversation_id,
		sources: found.map((hit) => pilotHit(hit, "typesense")),
	};
}
