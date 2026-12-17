import type { Env } from "./index";
import { GROUP_TYPES, mixedTypeOrder, orderGroups } from "./grouping";
import { mapHit } from "./pgSearch";
import type { ValidatedFilters } from "./validation";

const INDEX = "queer_guide_search_pilot";
const APP_ID = "L47ZVL9S8N";
const FACETS = ["type", "city", "country", "category", "tags", "target_groups", "is_featured", "is_free"];
const ATTRIBUTES = [
	"objectID", "entityId", "type", "title", "description", "category", "city", "country",
	"imageUrl", "slug", "_geoloc", "start_date", "end_date", "featured", "is_free",
	"price_min", "price_max", "tags",
];

interface AlgoliaParams {
	query: string;
	page: number;
	hitsPerPage: number;
	filters: string;
	facets?: string[];
}

interface AlgoliaResult {
	hits: Array<Record<string, unknown> & { objectID: string; entityId: string }>;
	nbHits: number;
	facets?: Record<string, Record<string, number>>;
}

export function pilotKey(request: Request, env: Env): string | null {
	if (new URL(request.url).searchParams.get("search_engine") !== "algolia" || !env.ALGOLIA_PILOT) return null;
	try {
		const { key, expires } = JSON.parse(env.ALGOLIA_PILOT);
		return typeof key === "string" && key && Date.parse(expires) > Date.now() ? key : null;
	} catch {
		return null;
	}
}

function anyOf(attribute: string, values: string[] = []): string | null {
	if (!values.length) return null;
	return `(${values.map((value) => `${attribute}:${JSON.stringify(value)}`).join(" OR ")})`;
}

function queryParams(query: string, types: string[], options: ValidatedFilters, hitsPerPage: number, page: number): AlgoliaParams {
	const filters = [
		anyOf("type", types),
		anyOf("city", options.city || options.location ? [options.city || options.location!] : []),
		anyOf("country", options.country ? [options.country] : []),
		anyOf("category", options.categories),
		anyOf("target_groups", options.target_groups),
		anyOf("tags", options.tags),
		options.featured ? "is_featured:true" : null,
		options.is_free === undefined ? null : `is_free:${options.is_free}`,
		`event_active_until >= ${Math.floor(Date.now() / 1000) - 86400}`,
	].filter(Boolean).join(" AND ");
	return { query, page, hitsPerPage, filters };
}

export function supportsPilotFilters(filters: ValidatedFilters, hitsPerPage: number, page: number): boolean {
	return !filters.tags?.length && !filters.cluster_ids?.length && !filters.city_id &&
		filters.lat == null && filters.lng == null && filters.radius == null &&
		filters.date_from == null && filters.date_to == null &&
		filters.price_min == null && filters.price_max == null &&
		(!filters.sort || filters.sort === "relevance") && (page + 1) * hitsPerPage <= 1000;
}

async function search(env: Env, key: string, queries: AlgoliaParams[]): Promise<AlgoliaResult[]> {
	const response = await fetch(`https://${APP_ID}-dsn.algolia.net/1/indexes/*/queries`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-algolia-application-id": APP_ID,
			"x-algolia-api-key": key,
		},
		body: JSON.stringify({ requests: queries.map((query) => ({
			indexName: INDEX,
			...query,
			analytics: false,
			clickAnalytics: false,
			enablePersonalization: false,
			attributesToRetrieve: ATTRIBUTES,
			attributesToHighlight: [],
			attributesToSnippet: [],
		})) }),
		signal: AbortSignal.timeout(1100),
	});
	if (!response.ok) throw new Error(`Algolia HTTP ${response.status}`);
	const { results } = await response.json<{ results?: AlgoliaResult[] }>();
	if (results?.length !== queries.length ||
		results.some((result) => !Array.isArray(result.hits) || !Number.isInteger(result.nbHits))) {
		throw new Error("Invalid Algolia search response");
	}

	// A snapshot can lag a deletion or a safety change. Discard the whole
	// response, including its facet counts, when a returned hit is now hidden.
	const ids = [...new Set(results.flatMap(({ hits }) => hits.map((hit) => hit.objectID)))];
	if (ids.length) {
		if (ids.some((id) => !/^[a-z_]+:[0-9a-f-]{36}$/.test(id))) throw new Error("Invalid Algolia object ID");
		const url = new URL("/rest/v1/search_documents", env.SUPABASE_URL);
		url.searchParams.set("select", "doc_id");
		url.searchParams.set("doc_id", `in.(${ids.join(",")})`);
		url.searchParams.set("safety_gated", "is.false");
		url.searchParams.set("closed_at", "is.null");
		url.searchParams.set("or", "(liveness_status.is.null,liveness_status.not.in.(dead,cancelled,dead_link,sold_out))");
		const checked = await fetch(url, {
			headers: {
				apikey: env.SUPABASE_SERVICE_KEY,
				authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
			},
			signal: AbortSignal.timeout(900),
		});
		if (!checked.ok || (await checked.json<unknown[]>()).length !== ids.length) {
			throw new Error("Algolia snapshot contains unavailable results");
		}
	}
	return results;
}

function hit(record: AlgoliaResult["hits"][number]) {
	return { ...mapHit({ ...record, objectID: record.entityId }), _source: "algolia" };
}

export async function algoliaSearch(
	env: Env, key: string, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
) {
	const groupTypes = grouped ? GROUP_TYPES.filter((type) => !types.length || types.includes(type)) : [];
	const [mixed, ...sections] = await search(env, key, [
		{ ...queryParams(query, types, filters, hitsPerPage, grouped ? 0 : page), facets: FACETS },
		...groupTypes.map((type) => queryParams(query, [type], filters, perType, 0)),
	]);
	if (!mixed.hits.length) return null;
	const hits = mixed.hits.map(hit);
	const common = { totalHits: mixed.nbHits, facetDistribution: mixed.facets ?? {} };
	if (grouped) {
		const groups = orderGroups(hits, groupTypes.map((type, index) => ({
			type, total: sections[index].nbHits, hits: sections[index].hits.map(hit),
		})), query);
		return { ...common, groupBy: "type", perType, groups, typeOrder: mixedTypeOrder(hits) };
	}
	return { ...common, hits, suggestions: hits.slice(0, 5), nbHits: hits.length, hitsPerPage, page };
}

export async function algoliaAutocomplete(env: Env, key: string, query: string, types: string[], limit: number) {
	const [result] = await search(env, key, [queryParams(query, types, {}, limit, 0)]);
	return result.hits.map((record) => ({ ...hit(record), title_formatted: null }));
}
