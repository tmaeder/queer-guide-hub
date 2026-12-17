import type { Env } from "./index";
import { GROUP_TYPES } from "./grouping";
import { formatPilotSearch, pilotHit, PILOT_FACETS, readPilotKey, validatePilotHitIds, type PilotResult } from "./pilotSearch";
import type { ValidatedFilters } from "./validation";

const INDEX = "queer_guide_search_pilot";
const APP_ID = "L47ZVL9S8N";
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

export function pilotKey(request: Request, env: Env): string | null {
	return new URL(request.url).searchParams.get("search_engine") === "algolia" ? readPilotKey(env.ALGOLIA_PILOT) : null;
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

async function search(env: Env, key: string, queries: AlgoliaParams[]): Promise<PilotResult[]> {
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
	const { results } = await response.json<{ results?: PilotResult[] }>();
	if (results?.length !== queries.length ||
		results.some((result) => !Array.isArray(result.hits) || !Number.isInteger(result.nbHits))) {
		throw new Error("Invalid Algolia search response");
	}

	await validatePilotHitIds(env, results);
	return results;
}

export async function algoliaSearch(
	env: Env, key: string, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
) {
	const groupTypes = grouped ? GROUP_TYPES.filter((type) => !types.length || types.includes(type)) : [];
	const results = await search(env, key, [
		{ ...queryParams(query, types, filters, hitsPerPage, grouped ? 0 : page), facets: PILOT_FACETS },
		...groupTypes.map((type) => queryParams(query, [type], filters, perType, 0)),
	]);
	return formatPilotSearch(results, "algolia", query, hitsPerPage, page, grouped ? groupTypes : null, perType);
}

export async function algoliaAutocomplete(env: Env, key: string, query: string, types: string[], limit: number) {
	const [result] = await search(env, key, [queryParams(query, types, {}, limit, 0)]);
	return result.hits.map((record) => ({ ...pilotHit(record, "algolia"), title_formatted: null }));
}
