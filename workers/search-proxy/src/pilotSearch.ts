import type { Env } from "./index";
import { mixedTypeOrder, orderGroups } from "./grouping";
import { mapHit } from "./pgSearch";
import type { ValidatedFilters } from "./validation";

export const PILOT_FACETS = ["type", "city", "country", "category", "tags", "target_groups", "is_featured", "is_free"];

export type PilotRecord = Record<string, unknown> & { objectID: string; entityId: string };
export interface PilotResult {
	hits: PilotRecord[];
	nbHits: number;
	facets?: Record<string, Record<string, number>>;
}

export function readPilotKey(settings?: string): string | null {
	if (!settings) return null;
	try {
		const { key, expires } = JSON.parse(settings);
		return typeof key === "string" && key && Date.parse(expires) > Date.now() ? key : null;
	} catch {
		return null;
	}
}

export function supportsPilotFilters(filters: ValidatedFilters, hitsPerPage: number, page: number): boolean {
	return !filters.bounds && !filters.distinct && !filters.tags?.length && !filters.cluster_ids?.length && !filters.city_id &&
		filters.lat == null && filters.lng == null && filters.radius == null &&
		filters.date_from == null && filters.date_to == null &&
		filters.price_min == null && filters.price_max == null &&
		(!filters.sort || filters.sort === "relevance") && (page + 1) * hitsPerPage <= 1000;
}


export async function validatePilotHitIds(env: Env, results: PilotResult[]): Promise<void> {
	const ids = [...new Set(results.flatMap(({ hits }) => hits.map((hit) => hit.objectID)))];
	// A snapshot can lag a deletion or a safety change. Discard the whole
	// response, including its facet counts, when a returned hit is now hidden.
	if (ids.length) {
		if (ids.some((id) => !/^[a-z_]+:[0-9a-f-]{36}$/.test(id))) throw new Error("Invalid search pilot object ID");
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
			throw new Error("Search pilot snapshot contains unavailable results");
		}
	}
}

export function pilotHit(record: PilotRecord, backend: string) {
	return { ...mapHit({ ...record, objectID: record.entityId }), _source: backend };
}

export function formatPilotSearch(
	[mixed, ...sections]: PilotResult[], backend: string, query: string,
	hitsPerPage: number, page: number, groupsRequested: readonly string[] | null, perType: number, allowEmpty = false,
) {
	if (!mixed.hits.length && !allowEmpty) return null;
	const hits = mixed.hits.map((record) => pilotHit(record, backend));
	const common = { totalHits: mixed.nbHits, facetDistribution: mixed.facets ?? {} };
	if (groupsRequested) {
		const groups = orderGroups(hits, groupsRequested.map((type, index) => ({
			type, total: sections[index].nbHits, hits: sections[index].hits.map((record) => pilotHit(record, backend)),
		})), query);
		return { ...common, groupBy: "type", perType, groups, typeOrder: mixedTypeOrder(hits) };
	}
	return { ...common, hits, suggestions: hits.slice(0, 5), nbHits: hits.length, hitsPerPage, page };
}
