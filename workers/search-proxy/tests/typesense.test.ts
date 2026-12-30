import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { PUBLIC_COLLECTION, SEMANTIC_COLLECTION, typesenseAutocomplete, typesenseConversation, typesenseHybrid, typesenseSimilar, typesenseFacetQuery, typesenseTarget, typesenseSearch } from "../src/typesense";
import { syncTypesense } from "../src/typesenseSync";
import { syncTypesenseSemantic } from "../src/typesenseSemanticSync";
import { advancedDocument } from "../src/typesenseStructured";

const entityId = "00000000-0000-0000-0000-000000000001";
const id = `city:${entityId}`;
const document = { id, entityId, type: "city", title: "Zurich" };
const env = {
	TYPESENSE_PILOT: JSON.stringify({ key: "fixture", expires: "2099-01-01" }),
	SUPABASE_URL: "https://example.supabase.co",
	SUPABASE_SERVICE_KEY: "fixture",
	SESSION_CACHE: { get: async () => null, put: async () => {} },
} as unknown as Env;

afterEach(() => vi.unstubAllGlobals());

describe("NAS Typesense pilot", () => {
	it("requires an explicit opt-in, the private binding and an active key", () => {
		const configured = { ...env, TYPESENSE_NAS: {} as Fetcher };
		const request = new Request("https://search.queer.guide/search?search_engine=typesense");
		expect(typesenseTarget(request, configured, false)).toMatchObject({ key: "fixture" });
		expect(typesenseTarget(request, env, false)).toBeNull();
		expect(typesenseTarget(request, { ...configured, TYPESENSE_PILOT: '{"key":"fixture","expires":"2000-01-01"}' }, false)).toBeNull();
		expect(typesenseTarget(new Request("https://search.queer.guide/search"), configured, false)).toBeNull();
	});

	it("defaults public requests to the complete index and preserves explicit Postgres and authenticated search", () => {
		const configured = { ...env, TYPESENSE_NAS: {} as Fetcher, TYPESENSE_PUBLIC_KEY: "public-scope" };
		const url = "https://search.queer.guide/search";
		expect(typesenseTarget(new Request(url), configured, false)).toEqual({ key: "public-scope", collection: PUBLIC_COLLECTION });
		expect(typesenseTarget(new Request(url), configured, true)).toBeNull();
		expect(typesenseTarget(new Request(url + "?search_engine=postgres"), configured, false)).toBeNull();
		expect(typesenseTarget(new Request(url + "?search_engine=algolia"), configured, false)).toBeNull();
	});

	it("moves members to Typesense only once the index holds gated rows, and filters them for anonymous callers", async () => {
		const url = "https://search.queer.guide/search";
		const base = { ...env, TYPESENSE_NAS: {} as Fetcher, TYPESENSE_PUBLIC_KEY: "public-scope", TYPESENSE_MEMBER_KEY: "member-scope" };
		// Member key alone is not enough: without gated rows a member would lose content.
		expect(typesenseTarget(new Request(url), base, true)).toBeNull();
		const gated = { ...base, TYPESENSE_GATED_FIELD: "1" };
		expect(typesenseTarget(new Request(url), gated, true)).toMatchObject({ key: "member-scope", member: true });
		expect(typesenseTarget(new Request(url), gated, true)).not.toHaveProperty("excludeGated");
		expect(typesenseTarget(new Request(url + "?search_engine=postgres"), gated, true)).toBeNull();
		expect(typesenseTarget(new Request(url), gated, false)).toMatchObject({ key: "public-scope", excludeGated: true });
		expect(typesenseTarget(new Request(url + "?search_engine=typesense"), gated, false)).toMatchObject({ excludeGated: true });

		const fetchNas = vi.fn(async (_url: string, options: RequestInit) =>
			Response.json({ results: JSON.parse(String(options.body)).searches.map(() => ({ hits: [], found: 0 })) }));
		const nas = { ...gated, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		await typesenseSearch(nas, typesenseTarget(new Request(url), nas, false)!, "dubai", [], {}, 10, 0, false, 3);
		await typesenseSearch(nas, typesenseTarget(new Request(url), nas, true)!, "dubai", [], {}, 10, 0, false, 3);
		const [anon, member] = fetchNas.mock.calls.map(([, options]) => JSON.parse(String(options.body)).searches[0]);
		expect(anon.filter_by).toContain("safety_gated:!=true");
		expect(member.filter_by).not.toContain("safety_gated");
	});

	it("member validation keeps gated hits, anonymous validation drops them", async () => {
		const checks: string[] = [];
		vi.stubGlobal("fetch", vi.fn(async (url: URL) => { checks.push(url.searchParams.get("safety_gated") ?? "any"); return Response.json([{ doc_id: id }]); }));
		const fetchNas = vi.fn(async () => Response.json({ results: [{ found: 1, hits: [{ document }] }] }));
		const nas = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		await typesenseSearch(nas, { key: "k", collection: PUBLIC_COLLECTION, member: true }, "zurich", [], {}, 10, 0, false, 3);
		await typesenseSearch(nas, { key: "k", collection: PUBLIC_COLLECTION }, "zurich", [], {}, 10, 0, false, 3);
		expect(checks).toEqual(["any", "is.false"]);
	});

	it("maps grouped hits and facets and puts the exact city ahead of unrelated matches", async () => {
		const fetchNas = vi.fn(async (_input: string, init?: RequestInit) => {
			const { searches } = JSON.parse(String(init?.body));
			expect(searches).toHaveLength(2);
			expect(searches[0].sort_by).toContain('_eval(city_key:=`zurich`):desc');
			expect(searches[0].filter_by).toContain('country:=[`Switzerland`]');
			expect(searches[0].prefix).toBe(false);
			return Response.json({ results: [
				{ hits: [{ document }], found: 1, facet_counts: [{ field_name: "type", counts: [{ value: "city", count: 1 }] }] },
				{ hits: [{ document }], found: 1 },
			] });
		});
		vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
			expect(url.searchParams.get("safety_gated")).toBe("is.false");
			return Response.json([{ doc_id: id }]);
		}));
		const result = await typesenseSearch(
			{ ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher },
			{ key: "fixture", collection: PUBLIC_COLLECTION }, "Zürich", ["city"], { country: "Switzerland" }, 20, 0, true, 4,
		);
		expect(result).toMatchObject({
			totalHits: 1,
			facetDistribution: { type: { city: 1 } },
			groups: [{ type: "city", total: 1, hits: [{ id: entityId, title: "Zurich", _source: "typesense" }] }],
		});
	});

	it("boosts populous city prefixes and public venue intent only in tuned mode", async () => {
		const fetchNas = vi.fn(async (_url: string, _options: RequestInit) =>
			Response.json({ results: [{ hits: [], found: 0 }] }));
		const configured = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const target = { key: "public-scope", collection: PUBLIC_COLLECTION, tuned: true };
		await typesenseAutocomplete(configured, target, "zür", [], 5);
		await typesenseSearch(configured, target, "lesbian bar", [], {}, 5, 0, false, 3);
		await typesenseSearch(configured, target, "lesbian bar project", [], {}, 5, 0, false, 3);
		await typesenseAutocomplete(configured, { ...target, tuned: false }, "zür", [], 5);
		await typesenseSearch(configured, target, "Berlin", ["city"], {}, 5, 0, false, 3);
		const queries = fetchNas.mock.calls.map(([, options]) => JSON.parse(String(options.body)).searches[0]);
		expect(queries[0]).toMatchObject({ max_candidates: 32, sort_by: expect.stringContaining("city_population:>=100000") });
		expect(queries[1].sort_by).toContain("_eval(type:=venue)");
		expect(queries[2].sort_by).not.toContain("_eval(type:=venue)");
		expect(queries[3]).not.toHaveProperty("max_candidates");
		expect(queries[4].sort_by).toContain("city_key:=`berlin` && city_population:>=1000000");
	});

	it("sorts and facets marketplace prices, event dates, and nearby venue hits", async () => {
		const fetchNas = vi.fn(async (_url: string, options: RequestInit) =>
			Response.json({ results: JSON.parse(String(options.body)).searches.map(() => ({ hits: [], found: 0 })) }));
		const configured = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const target = { key: "public-scope", collection: PUBLIC_COLLECTION, structured: true };
		await typesenseSearch(configured, target, "*", ["marketplace"], { price_min: 5, price_max: 20, sort: "price_asc" }, 10, 0, false, 3);
		await typesenseSearch(configured, target, "*", ["event"], { date_from: "2026-12-17", sort: "date_asc" }, 10, 0, false, 3);
		await typesenseSearch(configured, target, "*", ["venue"], { lat: 52.52, lng: 13.4, radius: 5, sort: "distance" }, 10, 0, false, 3);
		const [marketplace, event, nearby] = fetchNas.mock.calls.map(([, options]) => JSON.parse(String(options.body)).searches[0]);
		expect(marketplace.sort_by).toBe("search_price_min(missing_values:last):asc,_text_match:desc");
		expect(marketplace.filter_by).toContain("search_price_high:>=5 && search_price_low:<=20");
		expect(marketplace.facet_by).toBe("type,tags");
		expect(event.filter_by).toContain(`search_end:>=${Date.parse("2026-12-17") / 1000}`);
		expect(event.sort_by).toContain("search_start(missing_values:last):asc");
		expect(nearby.filter_by).toContain("search_geo:(52.52,13.4,5 km)");
		expect(nearby.sort_by).toContain("search_geo(52.52,13.4):asc");
		// Range scopes ask for price/date bounds without the reader's own range filter.
		const marketplaceStats = JSON.parse(String(fetchNas.mock.calls[0][1].body)).searches[1];
		expect(marketplaceStats.facet_by).toBe("search_price_low,search_price_high,search_start");
		expect(marketplaceStats.filter_by).not.toContain("search_price");
		expect(JSON.parse(String(fetchNas.mock.calls[2][1].body)).searches).toHaveLength(1);
	});

	it("returns sentinel highlights and range stats, and survives a failed stats search", async () => {
		const highlighted = { ...document, id, type: "event", title: "Pride Night" };
		const fetchNas = vi.fn(async (_url: string, options: RequestInit) => {
			const { searches } = JSON.parse(String(options.body));
			expect(searches[0]).toMatchObject({ highlight_fields: "title,description", highlight_start_tag: "\u0001", highlight_end_tag: "\u0002" });
			expect(searches[0].highlight_start_tag).not.toContain("<");
			return Response.json({ results: [
				{ found: 1, hits: [{ document: highlighted, highlight: {
					title: { snippet: "\u0001Pride\u0002 Night" }, description: { snippet: "no marker here" },
				} }] },
				{ found: 3, hits: [], facet_counts: [
					{ field_name: "search_price_low", counts: [], stats: { min: 0, max: 40 } },
					{ field_name: "search_price_high", counts: [], stats: { min: 5, max: 80 } },
					{ field_name: "search_start", counts: [], stats: { min: 100, max: 200 } },
				] },
			] });
		});
		vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ doc_id: id }])));
		const configured = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const target = { key: "public-scope", collection: PUBLIC_COLLECTION, structured: true };
		const result = await typesenseSearch(configured, target, "pride", ["event"], {}, 10, 0, false, 3);
		expect(result).toMatchObject({
			facetStats: { price: { min: 0, max: 80 }, date: { min: 100, max: 200 } },
			hits: [{ title: "Pride Night", _highlight: { title: "\u0001Pride\u0002 Night" } }],
		});
		expect((result as { hits: { _highlight: Record<string, unknown> }[] }).hits[0]._highlight).not.toHaveProperty("snippet");

		fetchNas.mockImplementationOnce(async () => Response.json({ results: [
			{ found: 1, hits: [{ document: highlighted }] },
			{ code: 400, error: "Could not find a facet field named `search_price_low`" },
		] }));
		const degraded = await typesenseSearch(configured, target, "pride", ["event"], {}, 10, 0, false, 3);
		expect(degraded).toMatchObject({ totalHits: 1 });
		expect(degraded).not.toHaveProperty("facetStats");
	});

	it("retries a rejected structured search as a plain Typesense search, but not a filtered or timed-out one", async () => {
		const bodies: Record<string, unknown>[] = [];
		const fetchNas = vi.fn(async (_url: string, options: RequestInit) => {
			const { searches } = JSON.parse(String(options.body));
			bodies.push(searches[0]);
			if (searches[0].synonym_sets) return new Response("synonym set not found", { status: 404 });
			return Response.json({ results: searches.map(() => ({ hits: [], found: 0 })) });
		});
		const nas = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const target = { key: "k", collection: PUBLIC_COLLECTION, structured: true, tuned: true };
		await expect(typesenseSearch(nas, target, "sauna", ["venue"], {}, 10, 0, false, 3)).resolves.toBeNull();
		expect(bodies[0]).toHaveProperty("synonym_sets");
		expect(bodies[1]).not.toHaveProperty("synonym_sets");
		// A geo filter only structured mode can express must not be silently dropped.
		await expect(typesenseSearch(nas, target, "sauna", ["venue"], { lat: 52.5, lng: 13.4, radius: 5 }, 10, 0, false, 3))
			.rejects.toThrow("Typesense HTTP 404");
	});

	it("drops hits the snapshot has not caught up with instead of failing the search", async () => {
		const stale = `venue:${"0".repeat(8)}-0000-0000-0000-000000000002`;
		const fetchNas = vi.fn(async () => Response.json({ results: [{ found: 2, hits: [
			{ document }, { document: { ...document, id: stale, entityId: stale.slice(6) } },
		] }] }));
		vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ doc_id: id }])));
		const result = await typesenseSearch({ ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher },
			{ key: "public-scope", collection: PUBLIC_COLLECTION }, "zurich", [], {}, 10, 0, false, 3);
		expect(result).toMatchObject({ totalHits: 1, hits: [{ title: "Zurich" }] });
	});

	it("searches inside one facet's values", async () => {
		const fetchNas = vi.fn(async (_url: string, options: RequestInit) => {
			const [search] = JSON.parse(String(options.body)).searches;
			expect(search).toMatchObject({ facet_by: "tags", facet_query: "tags:dark room", per_page: 0, max_facet_values: 30 });
			expect(search.filter_by).not.toContain("tags:=");
			return Response.json({ results: [{ found: 4, hits: [], facet_counts: [{ field_name: "tags", counts: [{ value: "darkroom", count: 4 }] }] }] });
		});
		const values = await typesenseFacetQuery({ ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher },
			{ key: "public-scope", collection: PUBLIC_COLLECTION, structured: true }, "*", ["venue"], { tags: ["sauna"] }, "tags", "dark`room");
		expect(values).toEqual({ darkroom: 4 });
	});

	it("handles bounding boxes across the date line and preserves zero distinct matches", async () => {
		const fetchNas = vi.fn(async (_url: string, _options: RequestInit) =>
			Response.json({ results: [{ grouped_hits: [], found: 0 }] }));
		const configured = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const result = await typesenseSearch(configured, { key: "public-scope", collection: PUBLIC_COLLECTION, structured: true },
			"landmark", ["landmark"], { bounds: { south: -22, west: 178, north: -16, east: -178 }, distinct: true }, 10, 0, false, 3);
		const { searches: [search] } = JSON.parse(String(fetchNas.mock.calls[0][1].body));
		expect(search).toMatchObject({ group_by: "search_distinct", group_limit: 1 });
		expect(search.filter_by).toContain("(search_geo:(-22,178,-22,180,-16,180,-16,178) || search_geo:(-22,-180,-22,-178,-16,-178,-16,-180))");
		expect(result).toMatchObject({ totalHits: 0, hits: [] });
	});

	it("keeps category alternatives and scopes facets and synonyms to the content type", async () => {
		const fetchNas = vi.fn(async (_url: string, _options: RequestInit) => Response.json({
			results: [
				{ hits: [{ document }], found: 1, facet_counts: [{ field_name: "category", counts: [{ value: "bar", count: 1 }] }] },
				{ hits: [], found: 2, facet_counts: [{ field_name: "category", counts: [{ value: "bookshop", count: 1 }] }] },
			],
		}));
		vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ doc_id: id }])));
		const configured = { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const result = await typesenseSearch(configured,
			{ key: "public-scope", collection: PUBLIC_COLLECTION, structured: true, tuned: true },
			"bookshop", ["venue"], { country: "DE", categories: ["bar"] }, 10, 0, false, 3);
		const { searches: [main, options] } = JSON.parse(String(fetchNas.mock.calls[0][1].body));
		expect(main).toMatchObject({
			facet_by: "type,city,country,category,tags,is_featured",
			synonym_sets: "qg-public-synonyms-v1,qg-venue-synonyms-v1",
			filter_by: expect.stringContaining("country:=[`DE`,`de`,`Germany`]"),
		});
		expect(main.filter_by).toContain("category:=[`bar`]");
		expect(options.filter_by).not.toContain("category:=");
		expect(result?.facetDistribution).toMatchObject({ category: { bar: 1 }, category_options: { bookshop: 1 } });
	});

	it("indexes structured fields from source records without changing source values", () => {
		const record = { title: " CafÉ ", type: "venue", city: "Zürich", country: "CH", _geoloc: { lat: 47.37, lng: 8.54 },
			start_date: 100.2, price_min: 0, price_max: 24.99, trust_score: 9 };
		advancedDocument(record);
		expect(record).toMatchObject({
			search_geo: [47.37, 8.54], search_start: 100, search_end: 101,
			search_price_min: 0, search_price_low: 0, search_price_high: 24.99, search_trust: 9,
			search_distinct: "venue\u001fcafe\u001fzurich\u001fch", title: " CafÉ ",
		});
	});

	it("uses Postgres autocomplete if the NAS cannot be reached", async () => {
		const fetchNas = vi.fn(async (_input: string, _init?: RequestInit) => { throw new Error("NAS offline"); });
		vi.stubGlobal("fetch", vi.fn(async (url: string) => {
			expect(new URL(url).pathname).toBe("/rest/v1/rpc/search_autocomplete");
			return Response.json([{ objectID: entityId, title: "Zurich", type: "city" }]);
		}));
		const response = await worker.fetch(new Request("https://search.queer.guide/autocomplete", {
			method: "POST", headers: { "content-type": "application/json" }, body: '{"query":"zur","types":["city"]}',
		}), { ...env, TYPESENSE_PUBLIC_KEY: "public-scope", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher }, {} as ExecutionContext);
		expect(fetchNas).toHaveBeenCalledOnce();
		expect(JSON.parse(String(fetchNas.mock.calls[0][1]?.body)).searches[0].prefix).toBe(true);
		expect(response.status).toBe(200);
		expect(response.headers.has("X-Search-Backend")).toBe(false);
		await expect(response.json()).resolves.toMatchObject({ suggestions: [{ title: "Zurich" }] });
	});

	it("federates keyword and native hybrid search with an authoritative record join", async () => {
		const relatedEntity = "00000000-0000-0000-0000-000000000002";
		const relatedId = `city:${relatedEntity}`;
		const related = { id: relatedId, entityId: relatedEntity, title: "Winterthur", type: "city" };
		const fetchNas = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ results: [
			{ hits: [{ document }], found: 1 },
			{ hits: [
				{ document: { [PUBLIC_COLLECTION]: document }, vector_distance: 0.03 },
				{ document: { [PUBLIC_COLLECTION]: related }, vector_distance: 0.1 },
			], found: 2 },
		] }));
		const validation = vi.fn(async () => Response.json([{ doc_id: id }, { doc_id: relatedId }]));
		vi.stubGlobal("fetch", validation);
		const configured = { ...env, TYPESENSE_SEMANTIC_KEY: "semantic", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const result = await typesenseHybrid(configured, { key: "lexical", collection: PUBLIC_COLLECTION, structured: true },
			"Swiss city", ["city"], { country: "CH" }, 5, Array<number>(1024).fill(0.01));
		expect(fetchNas).toHaveBeenCalledOnce();
		const { headers, body } = fetchNas.mock.calls[0][1];
		const { searches } = JSON.parse(String(body));
		expect(headers).toMatchObject({ "x-typesense-api-key": "semantic" });
		expect(searches.map((search: { collection: string }) => search.collection)).toEqual([PUBLIC_COLLECTION, SEMANTIC_COLLECTION]);
		expect(searches[1].filter_by).toContain("$" + PUBLIC_COLLECTION + "(type:=[`city`] && country:=[`CH`,`ch`,`Switzerland`]");
		expect(searches[1].exclude_fields).toBe("embedding");
		expect(result).toMatchObject({ searchMode: "hybrid", totalHits: 1, relatedHits: [{ title: "Winterthur" }] });
		expect(result?.relatedHits).toHaveLength(1);
	});

	it("uses the saved vector for similar records and rejects stale seed records before querying NAS", async () => {
		const relatedId = "city:00000000-0000-0000-0000-000000000002";
		const fetchNas = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ results: [{
			hits: [{ document: { [PUBLIC_COLLECTION]: { ...document, id: relatedId, entityId: relatedId.slice(5) } } }],
			found: 1,
		}] }));
		vi.stubGlobal("fetch", vi.fn()
			.mockResolvedValueOnce(Response.json([{ doc_id: id }]))
			.mockResolvedValueOnce(Response.json([{ doc_id: relatedId }]))
			.mockResolvedValueOnce(Response.json([])));
		const configured = { ...env, TYPESENSE_SEMANTIC_KEY: "semantic", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const target = { key: "lexical", collection: PUBLIC_COLLECTION };
		await expect(typesenseSimilar(configured, target, "city", entityId, ["city"], 5))
			.resolves.toMatchObject([{ objectID: relatedId.slice(5) }]);
		const { searches } = JSON.parse(String(fetchNas.mock.calls[0][1].body));
		expect(searches[0].vector_query).toBe(`embedding:([],id:city-${entityId},k:5,ef:64)`);
		await expect(typesenseSimilar(configured, target, "city", entityId, ["city"], 5)).rejects.toThrow("unavailable");
		expect(fetchNas).toHaveBeenCalledOnce();
	});

	it("limits conversational retrieval to verified public candidates and returns only source cards", async () => {
		const conversationId = "00000000-0000-0000-0000-000000000002";
		const hits = [{ document: { [PUBLIC_COLLECTION]: document } }];
		const fetchNas = vi.fn()
			.mockResolvedValueOnce(Response.json({ results: [{ hits, found: 1 }] }))
			.mockResolvedValueOnce(Response.json({
				conversation: { conversation_id: conversationId, answer: "Zürich is in Switzerland.", conversation_history: ["private"] },
				results: [{ hits, found: 1 }],
			}));
		const fetchSource = vi.fn(async () => Response.json([{ doc_id: id }]));
		vi.stubGlobal("fetch", fetchSource);
		const configured = { ...env, TYPESENSE_SEMANTIC_KEY: "semantic", TYPESENSE_CONVERSATION_MODEL: "pilot",
			TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		const result = await typesenseConversation(configured, "Where is Zurich?", Array<number>(1024).fill(0.02), ["city"], conversationId);
		const [url, init] = fetchNas.mock.calls[1] as [string, RequestInit];
		expect(new URL(url).searchParams.get("conversation_id")).toBe(conversationId);
		expect(JSON.parse(String(init.body)).searches[0].filter_by).toContain("document_id:=[`" + id + "`]");
		expect(fetchSource).toHaveBeenCalledTimes(2);
		expect(result).toEqual(expect.objectContaining({ answer: "Zürich is in Switzerland.", conversationId, sources: [expect.objectContaining({ id: entityId })] }));
		expect(result).not.toHaveProperty("conversation_history");
	});


	it("never sends a stale directory candidate to the model for an explicit non-directory scope", async () => {
		const hiddenId = "venue:00000000-0000-0000-0000-000000000002";
		const hits = [{ document: { [PUBLIC_COLLECTION]: { id: hiddenId, entityId: hiddenId.split(":")[1], type: "venue", title: "Hidden fixture" } } }];
		const fetchNas = vi.fn().mockResolvedValueOnce(Response.json({ results: [{ hits, found: 1 }] }));
		vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ doc_id: hiddenId }])));
		const configured = { ...env, TYPESENSE_SEMANTIC_KEY: "semantic", TYPESENSE_CONVERSATION_MODEL: "pilot",
			TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher };
		await expect(typesenseConversation(configured, "Where is Zurich?", Array<number>(1024).fill(0.02), ["city"])).resolves.toBeNull();
		expect(fetchNas).toHaveBeenCalledOnce();
	});

	it("syncs public upserts and removals, acknowledges committed revisions and records rejected ones", async () => {
		const removed = "venue:00000000-0000-0000-0000-000000000002";
		const rejected = "venue:00000000-0000-0000-0000-000000000003";
		const fetchSource = vi.fn()
			.mockResolvedValueOnce(Response.json([
				{ revision: "1", doc_id: id, document: { ...document, title: "Zürich" } },
				{ revision: "2", doc_id: removed, document: null },
				{ revision: "3", doc_id: rejected, document: { id: rejected, title: "Venue", type: "venue" } },
			]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(Response.json(1));
		const fetchNas = vi.fn()
			.mockResolvedValueOnce(new Response('{"success":true}\n{"success":false}'))
			.mockResolvedValueOnce(Response.json({ num_deleted: 1 }));
		vi.stubGlobal("fetch", fetchSource);
		await expect(syncTypesense({
			...env, TYPESENSE_SYNC_KEY: "write-scope", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher,
		})).resolves.toBeUndefined();
		expect(JSON.parse(fetchNas.mock.calls[0][1].body.split("\n")[0])).toMatchObject({ id, city_key: "zurich" });
		expect(new URL(fetchNas.mock.calls[1][0]).searchParams.get("filter_by")).toContain(removed);
		expect((fetchSource.mock.calls[1][0] as URL).searchParams.get("revision")).toBe("in.(1,2)");
		expect(String(fetchSource.mock.calls[2][0])).toContain("record_typesense_search_rejections");
		expect(JSON.parse(fetchSource.mock.calls[2][1].body).p_rejections).toEqual([{ revision: "3", error: "rejected" }]);
	});

	it.each(["request", "receipt"])("names the public upsert when the %s times out", async (stage) => {
		const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
		const fetchSource = vi.fn().mockResolvedValueOnce(Response.json([{ revision: "1", doc_id: id, document }]));
		const fetchNas = vi.fn();
		if (stage === "request") fetchNas.mockRejectedValueOnce(timeout);
		else fetchNas.mockResolvedValueOnce({ ok: true, text: vi.fn().mockRejectedValueOnce(timeout) });
		vi.stubGlobal("fetch", fetchSource);

		await expect(syncTypesense({
			...env, TYPESENSE_SYNC_KEY: "write-scope", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher,
		})).rejects.toMatchObject({
			name: "TimeoutError", message: "Typesense sync timeout: public document upsert", cause: timeout,
		});
		expect(fetchSource).toHaveBeenCalledTimes(1);
	});

	it("names semantic embedding generation when Workers AI times out", async () => {
		const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
		const fetchSource = vi.fn().mockResolvedValueOnce(Response.json([
			{ revision: "1", doc_id: id, title: "Zurich", embedding: null, embedding_text: "Public city" },
		]));
		const fetchNas = vi.fn();
		vi.stubGlobal("fetch", fetchSource);

		await expect(syncTypesenseSemantic({
			...env, AI: { run: vi.fn().mockRejectedValueOnce(timeout) } as unknown as Ai,
			TYPESENSE_VECTOR_SYNC_KEY: "vectors-write", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher,
		})).rejects.toMatchObject({
			name: "TimeoutError", message: "Typesense sync timeout: semantic embedding generation", cause: timeout,
		});
		expect(fetchNas).not.toHaveBeenCalled();
		expect(fetchSource).toHaveBeenCalledTimes(1);
	});

	it("copies compatible vectors, embeds missing public text, and leaves rejected revisions pending", async () => {
		const vector = Array<number>(1024).fill(0.01);
		const incomplete = "venue:00000000-0000-0000-0000-000000000002";
		const removed = "venue:00000000-0000-0000-0000-000000000003";
		const fetchSource = vi.fn()
			.mockResolvedValueOnce(Response.json([
				{ revision: "1", doc_id: id, title: "Zurich", embedding: JSON.stringify(vector), embedding_text: null },
				{ revision: "2", doc_id: incomplete, title: "Venue", embedding: null, embedding_text: "Public venue" },
				{ revision: "3", doc_id: removed, title: null, embedding: null, embedding_text: null },
			]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const fetchNas = vi.fn()
			.mockResolvedValueOnce(new Response('{"success":true}\n{"success":false}'))
			.mockResolvedValueOnce(Response.json({ num_deleted: 1 }));
		const run = vi.fn(async () => ({ data: [vector] }));
		vi.stubGlobal("fetch", fetchSource);
		await expect(syncTypesenseSemantic({ ...env, AI: { run } as unknown as Ai,
			TYPESENSE_VECTOR_SYNC_KEY: "vectors-write", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher,
		})).rejects.toThrow("Some Typesense semantic changes were rejected");
		expect(run).toHaveBeenCalledWith("@cf/baai/bge-m3", { text: ["Public venue"] });
		const imported = fetchNas.mock.calls[0][1].body.trim().split("\n").map(JSON.parse);
		expect(imported).toMatchObject([
			{ id: id.replace(":", "-"), document_id: id, embedding: vector },
			{ id: incomplete.replace(":", "-"), document_id: incomplete, embedding: vector },
		]);
		expect(new URL(fetchNas.mock.calls[1][0]).searchParams.get("filter_by")).toBe("id:=[" + removed.replace(":", "-") + "]");
		expect((fetchSource.mock.calls[1][0] as URL).searchParams.get("revision")).toBe("in.(1,3)");
	});
});
