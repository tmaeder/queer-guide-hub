import type { Env } from "./index";
import { GROUP_TYPES } from "./grouping";
import type { ValidatedFilters } from "./validation";
import { formatPilotSearch, pilotHit, PILOT_FACETS, readPilotKey, validatePilotHitIds, type PilotRecord, type PilotResult } from "./pilotSearch";

export const PUBLIC_COLLECTION = "queer_guide_public_v1";
const PILOT_COLLECTION = "queer_guide_search_pilot";

interface TypesenseTarget {
	key: string;
	collection: string;
	tuned?: boolean;
}

interface TypesenseResult {
	found: number;
	hits: { document: Omit<PilotRecord, "objectID"> & { id: string; entityId: string } }[];
	facet_counts?: { field_name: string; counts: { value: string; count: number }[] }[];
}

export function typesenseTarget(request: Request, env: Env, authenticated: boolean): TypesenseTarget | null {
	if (!env.TYPESENSE_NAS) return null;
	const engine = new URL(request.url).searchParams.get("search_engine");
	if (env.TYPESENSE_PUBLIC_KEY && (engine === "typesense" || (!engine && !authenticated))) {
		return {
			key: env.TYPESENSE_PUBLIC_KEY, collection: PUBLIC_COLLECTION,
			...(env.TYPESENSE_RANKING_MODE === "tuned" ? { tuned: true } : {}),
		};
	}
	const pilotKey = engine === "typesense" ? readPilotKey(env.TYPESENSE_PILOT) : null;
	return pilotKey ? { key: pilotKey, collection: PILOT_COLLECTION } : null;
}

function exact(field: string, values: string[] = []): string | null {
	if (values.some((value) => value.includes("`"))) throw new Error("Unsupported Typesense filter value");
	return values.length ? `${field}:=[${values.map((value) => `\`${value}\``).join(",")}]` : null;
}

function params(query: string, types: string[], filters: ValidatedFilters, limit: number, page: number, autocomplete = false, tuned = false) {
	const city = filters.city || filters.location;
	const cityKey = query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
	const cityPrefix = autocomplete && /^[\p{L}\p{N}]+$/u.test(cityKey);
	let boost = "";
	if (cityPrefix) {
		const prefix = `city_key:=${cityKey}*`;
		boost = tuned
			? `_eval([(${prefix} && city_population:>=1000000):3,(${prefix} && city_population:>=100000):2,(${prefix}):1]):desc,`
			: `_eval(${prefix}):desc,`;
	} else if (tuned && !autocomplete && /\b(?:bars?|saunas?|bookshops?|bookstores?)(?:\s+(?:in|near)\s+.+)?$/iu.test(query)
		&& !/\b(?:news|history|rights|laws|project)\b/iu.test(query)) {
		boost = "_eval(type:=venue):desc,";
	} else if (/^[\p{L}\p{N} -]+$/u.test(cityKey)) {
		boost = `_eval(city_key:=\`${cityKey}\`):desc,`;
	}
	return {
		q: query,
		query_by: autocomplete ? "title,city_key" : "title,city_key,city,country,category,tags,description",
		query_by_weights: autocomplete ? "8,8" : "8,8,4,2,2,2,1",
		sort_by: `${boost}_text_match:desc,is_featured:desc`,
		...(tuned && cityPrefix && cityKey.length <= 4 ? { max_candidates: 32 } : {}),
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

async function search(env: Env, target: TypesenseTarget, searches: Record<string, unknown>[]): Promise<PilotResult[]> {
	if (!env.TYPESENSE_NAS) throw new Error("Typesense NAS binding unavailable");
	const response = await env.TYPESENSE_NAS.fetch("http://qg-typesense.internal:8108/multi_search", {
		method: "POST",
		headers: { "content-type": "application/json", "x-typesense-api-key": target.key },
		body: JSON.stringify({ searches: searches.map((params) => ({ ...params, collection: target.collection })) }),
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
	env: Env, target: TypesenseTarget, query: string, types: string[], filters: ValidatedFilters,
	hitsPerPage: number, page: number, grouped: boolean, perType: number,
) {
	const groupTypes = grouped ? GROUP_TYPES.filter((type) => !types.length || types.includes(type)) : [];
	const results = await search(env, target, [
		{ ...params(query, types, filters, hitsPerPage, grouped ? 0 : page, false, target.tuned), facet_by: PILOT_FACETS.join(",") },
		...groupTypes.map((type) => params(query, [type], filters, perType, 0, false, target.tuned)),
	]);
	return formatPilotSearch(results, "typesense", query, hitsPerPage, page, grouped ? groupTypes : null, perType);
}

export async function typesenseAutocomplete(env: Env, target: TypesenseTarget, query: string, types: string[], limit: number) {
	if (query === "*") return [];
	const [result] = await search(env, target, [params(query, types, {}, limit, 0, true, target.tuned)]);
	return result.hits.map((record) => ({ ...pilotHit(record, "typesense"), title_formatted: null }));
}
