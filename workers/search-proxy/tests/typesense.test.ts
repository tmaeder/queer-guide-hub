import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { PUBLIC_COLLECTION, typesenseAutocomplete, typesenseTarget, typesenseSearch } from "../src/typesense";
import { syncTypesense } from "../src/typesenseSync";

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
		const queries = fetchNas.mock.calls.map(([, options]) => JSON.parse(String(options.body)).searches[0]);
		expect(queries[0]).toMatchObject({ max_candidates: 32, sort_by: expect.stringContaining("city_population:>=100000") });
		expect(queries[1].sort_by).toContain("_eval(type:=venue)");
		expect(queries[2].sort_by).not.toContain("_eval(type:=venue)");
		expect(queries[3]).not.toHaveProperty("max_candidates");
	});

	it("uses Postgres autocomplete if the NAS cannot be reached", async () => {
		const fetchNas = vi.fn(async (_input: string, _init?: RequestInit) => { throw new Error("NAS offline"); });
		vi.stubGlobal("fetch", vi.fn(async (url: string) => {
			expect(new URL(url).pathname).toBe("/rest/v1/rpc/search_autocomplete");
			return Response.json([{ objectID: entityId, title: "Zurich", type: "city" }]);
		}));
		const response = await worker.fetch(new Request("https://search.queer.guide/autocomplete", {
			method: "POST", headers: { "content-type": "application/json" }, body: '{"query":"zur"}',
		}), { ...env, TYPESENSE_PUBLIC_KEY: "public-scope", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher }, {} as ExecutionContext);
		expect(fetchNas).toHaveBeenCalledOnce();
		expect(JSON.parse(String(fetchNas.mock.calls[0][1]?.body)).searches[0].prefix).toBe(true);
		expect(response.status).toBe(200);
		expect(response.headers.has("X-Search-Backend")).toBe(false);
		await expect(response.json()).resolves.toMatchObject({ suggestions: [{ title: "Zurich" }] });
	});

	it("syncs public upserts and removals and only acknowledges committed revisions", async () => {
		const removed = "venue:00000000-0000-0000-0000-000000000002";
		const rejected = "venue:00000000-0000-0000-0000-000000000003";
		const fetchSource = vi.fn()
			.mockResolvedValueOnce(Response.json([
				{ revision: "1", doc_id: id, document: { ...document, title: "Zürich" } },
				{ revision: "2", doc_id: removed, document: null },
				{ revision: "3", doc_id: rejected, document: { id: rejected, title: "Venue", type: "venue" } },
			]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const fetchNas = vi.fn()
			.mockResolvedValueOnce(new Response('{"success":true}\n{"success":false}'))
			.mockResolvedValueOnce(Response.json({ num_deleted: 1 }));
		vi.stubGlobal("fetch", fetchSource);
		await expect(syncTypesense({
			...env, TYPESENSE_SYNC_KEY: "write-scope", TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher,
		})).rejects.toThrow("Some Typesense sync records were rejected");
		expect(JSON.parse(fetchNas.mock.calls[0][1].body.split("\n")[0])).toMatchObject({ id, city_key: "zurich" });
		expect(new URL(fetchNas.mock.calls[1][0]).searchParams.get("filter_by")).toContain(removed);
		expect((fetchSource.mock.calls[1][0] as URL).searchParams.get("revision")).toBe("in.(1,2)");
	});
});
