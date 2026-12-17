import type { Env } from "./index";
import { GROUP_TYPES } from "./grouping";
import type { ValidatedFilters } from "./validation";
import { formatPilotSearch, pilotHit, PILOT_FACETS, readPilotKey, validatePilotHitIds, type PilotRecord, type PilotResult } from "./pilotSearch";

const COLLECTION = "queer_guide_search_pilot";

interface TypesenseResult {
	found: number;
	hits: { document: Omit<PilotRecord, "objectID"> & { id: string; entityId: string } }[];
	facet_counts?: { field_name: string; counts: { value: string; count: number }[] }[];
}

export function typesensePilotKey(request: Request, env: Env): string | null {
	return env.TYPESENSE_NAS && new URL(request.url).searchParams.get("search_engine") === "typesense"
		? readPilotKey(env.TYPESENSE_PILOT)
		: null;
}

function exact(field: string, values: string[] = []): string | null {
	if (values.some((value) => value.includes("`"))) throw new Error("Unsupported Typesense filter value");
	return values.length ? `${field}:=[${values.map((value) => `\`${value}\``).join(",")}]` : null;
}

function params(query: string, types: string[], filters: ValidatedFilters, limit: number, page: number, autocomplete = false) {
	const city = filters.city || filters.location;
	const cityKey = query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
	const cityMatch = /^[\p{L}\p{N} -]+$/u.test(cityKey)
		? autocomplete && /^[\p{L}\p{N}]+$/u.test(cityKey)
			? `_eval(city_key:=${cityKey}*):desc,`
			: `_eval(city_key:=\`${cityKey}\`):desc,`
		: "";
	return {
		collection: COLLECTION,
		q: query,
		query_by: autocomplete ? "title,city_key" : "title,city_key,city,country,category,tags,description",
		query_by_weights: autocomplete ? "8,8" : "8,8,4,2,2,2,1",
		sort_by: `${cityMatch}_text_match:desc,is_featured:desc`,
		prefix: autocomplete,
		drop_tokens_threshold: 0,
		highlight_fields: "none",
		per_page: limit,
		page: page + 1,
		filter_by: [
			exact("type", types),
			exact("city", city ? [city] : []),
			exact("country", filters.country ? [filters.country] : []),
			exact("category", filters.categories),
			exact("target_groups", filters.target_groups),
			filters.featured ? "is_featured:=true" : null,
			filters.is_free === undefined ? null : `is_free:=${filters.is_free}`,
			`event_active_until:>=${Math.floor(Date.now() / 1000) - 86400}`,
		].filter(Boolean).join(" && "),
	};
}

async function search(env: Env, key: string, searches: Record<string, unknown>[]): Promise<PilotResult[]> {
	if (!env.TYPESENSE_NAS) throw new Error("Typesense NAS binding unavailable");
	const response = await env.TYPESENSE_NAS.fetch("http://qg-typesense.internal:8108/multi_search", {
		method: "POST",
		headers: { "content-type": "application/json", "x-typesense-api-key": key },
		body: JSON.stringify({ searches }),
		signal: AbortSignal.timeout(searches.length > 1 ? 3000 : 1100),
	});
	if (!response.ok) throw new Error(`Typesense HTTP ${response.status}`);
	const { results } = await response.json<{ results?: TypesenseResult[] }>();
	if (results?.length !== searches.length ||
		results.some((result) => !Array.isArray(result.hits) || !Number.isInteger(result.found))) {
		throw new Error("Invalid Typesense search response");
	}
	const mapped = results.map((result) => ({
		hits: result.hits.map(({ document }) => ({ ...document, objectID: document.id })),
		nbHits: result.found,
		facets: Object.fromEntries((result.facet_counts ?? []).map(({ field_name, counts }) => [
			field_name, Object.fromEntries(counts.map(({ value, count }) => [value, count])),
		])),
	}));
	await validatePilotHitIds(env, mapped);
	return mapped;
}

export async function typesenseSearch(
	env: Env, key: string, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
) {
	const groupTypes = grouped ? GROUP_TYPES.filter((type) => !types.length || types.includes(type)) : [];
	const results = await search(env, key, [
		{ ...params(query, types, filters, hitsPerPage, grouped ? 0 : page), facet_by: PILOT_FACETS.join(",") },
		...groupTypes.map((type) => params(query, [type], filters, perType, 0)),
	]);
	return formatPilotSearch(results, "typesense", query, hitsPerPage, page, grouped ? groupTypes : null, perType);
}

export async function typesenseAutocomplete(env: Env, key: string, query: string, types: string[], limit: number) {
	if (query === "*") return [];
	const [result] = await search(env, key, [params(query, types, {}, limit, 0, true)]);
	return result.hits.map((record) => ({ ...pilotHit(record, "typesense"), title_formatted: null }));
}
