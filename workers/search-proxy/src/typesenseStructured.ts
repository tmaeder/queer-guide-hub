import type { ValidatedFilters } from "./validation";

const scopeFacets: Record<string, string> = {
	venue: "city,country,category,tags,is_featured",
	event: "city,country,category,tags,target_groups,is_free",
	marketplace: "tags",
	news: "category,tags",
	personality: "country,tags",
	city: "country",
	queer_village: "city,country,tags",
	tag: "category",
	milestone: "country,category,tags",
	country: "country",
	organization: "city,country,tags",
	guide: "category,tags",
	hotel: "city,country,category,tags,is_featured",
	festival: "city,country,category,tags",
	landmark: "city,country",
	cultural_node: "category",
	group: "",
};

export function structuredFacets(types: string[], fallback: string): string {
	const scope = types.length === 1 ? scopeFacets[types[0]] : undefined;
	return scope === undefined ? fallback : ["type", scope].filter(Boolean).join(",");
}

// Weights match title, city key, city, country, category, tags, description.
const scopeWeights: Record<string, string> = {
	venue: "10,8,5,2,5,3,1",
	event: "10,8,4,2,3,4,1",
	marketplace: "12,8,4,2,5,4,1",
	news: "10,8,4,2,3,5,2",
	personality: "14,8,4,2,2,3,1",
	city: "12,12,6,3,2,2,1",
	queer_village: "12,8,6,2,2,3,1",
	tag: "14,8,4,2,4,2,1",
	milestone: "12,8,4,3,3,4,2",
	country: "14,8,4,3,2,2,1",
	organization: "12,8,5,3,2,4,2",
	guide: "12,8,4,3,3,4,2",
	hotel: "12,8,5,2,2,3,1",
	festival: "12,8,5,2,4,3,1",
	landmark: "14,8,5,2,2,2,1",
	cultural_node: "12,8,4,2,5,2,2",
	group: "14,8,4,2,2,2,1",
};

export function structuredWeights(types: string[]): string {
	return (types.length === 1 && scopeWeights[types[0]]) || "8,8,4,2,2,2,1";
}

const scopeSynonyms: Record<string, string> = {
	venue: "qg-venue-synonyms-v1",
	event: "qg-event-synonyms-v1",
	hotel: "qg-hotel-synonyms-v1",
};

export function structuredSynonyms(types: string[]): string {
	const scope = types.length === 1 ? scopeSynonyms[types[0]] : undefined;
	return ["qg-public-synonyms-v1", scope].filter(Boolean).join(",");
}

const regions = new Intl.DisplayNames("en", { type: "region", fallback: "none" });

export function structuredCountries(code: string): string[] {
	return [...new Set([
		code, code.toLowerCase(), regions.of(code),
		...(code === "US" ? ["USA", "United States of America"] : []),
		...(code === "GB" ? ["UK", "Great Britain"] : []),
	].filter((name): name is string => !!name))];
}

function box(south: number, west: number, north: number, east: number) {
	return `search_geo:(${south},${west},${south},${east},${north},${east},${north},${west})`;
}

export function advancedDocument(document: Record<string, unknown>) {
	const { _geoloc, start_date, end_date, price_min, price_max, trust_score } = document;
	const location = _geoloc as { lat?: unknown; lng?: unknown } | undefined;
	if (typeof location?.lat === "number" && typeof location.lng === "number") {
		document.search_geo = [location.lat, location.lng];
	}
	if (typeof start_date === "number") {
		document.search_start = Math.floor(start_date);
		document.search_end = Math.ceil(typeof end_date === "number" ? end_date : start_date);
	}
	if (typeof price_min === "number") document.search_price_min = price_min;
	if (typeof price_min === "number" || typeof price_max === "number") {
		document.search_price_low = price_min ?? price_max;
		document.search_price_high = price_max ?? price_min;
	}
	if (typeof trust_score === "number") document.search_trust = Math.round(trust_score);
	if (typeof document.title === "string") {
		document.search_distinct = [document.type, document.title, document.city, document.country]
			.map((value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim())
			.join("\u001F");
	}
}

export function supportsStructuredFilters(filters: ValidatedFilters, hitsPerPage: number, page: number) {
	const { lat, lng, radius, bounds, sort } = filters;
	return !filters.cluster_ids?.length && !filters.city_id && (page + 1) * hitsPerPage <= 1000
		&& (lat === undefined) === (lng === undefined)
		&& (lat === undefined || Math.abs(lat) <= 90)
		&& (lng === undefined || Math.abs(lng) <= 180)
		&& (radius === undefined || (lat !== undefined && radius > 0))
		&& (sort !== "distance" || lat !== undefined)
		&& !(bounds && radius !== undefined);
}

export function structuredFilters(filters: ValidatedFilters): (string | null)[] {
	const { bounds, lat, lng, radius, date_from, date_to, price_min, price_max } = filters;
	let geo: string | null = null;
	if (bounds) {
		const { south, west, north, east } = bounds;
		geo = east > west ? box(south, west, north, east)
			: `(${box(south, west, north, 180)} || ${box(south, -180, north, east)})`;
	} else if (lat !== undefined && lng !== undefined && radius !== undefined) {
		geo = `search_geo:(${lat},${lng},${radius} km)`;
	}
	return [
		geo,
		date_from ? `search_end:>=${Math.ceil(Date.parse(date_from) / 1000)}` : null,
		date_to ? `search_start:<=${Math.floor(Date.parse(date_to) / 1000)}` : null,
		price_min !== undefined ? `search_price_high:>=${price_min}` : null,
		price_max !== undefined ? `search_price_low:<=${price_max}` : null,
	];
}

export function structuredSort(filters: ValidatedFilters, relevance: string): string {
	switch (filters.sort) {
		case "date_asc": return "search_start(missing_values:last):asc,_text_match:desc";
		case "date_desc": return "search_start(missing_values:last):desc,_text_match:desc";
		case "price_asc": return "search_price_min(missing_values:last):asc,_text_match:desc";
		case "price_desc": return "search_price_high(missing_values:last):desc,_text_match:desc";
		case "distance": return `search_geo(${filters.lat},${filters.lng}):asc,_text_match:desc`;
		case "trust": return "search_trust(missing_values:last):desc,_text_match:desc";
		default: return relevance;
	}
}
