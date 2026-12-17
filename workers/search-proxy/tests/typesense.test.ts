import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { typesensePilotKey, typesenseSearch } from "../src/typesense";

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
		expect(typesensePilotKey(request, configured)).toBe("fixture");
		expect(typesensePilotKey(request, env)).toBeNull();
		expect(typesensePilotKey(request, { ...configured, TYPESENSE_PILOT: '{"key":"fixture","expires":"2000-01-01"}' })).toBeNull();
		expect(typesensePilotKey(new Request("https://search.queer.guide/search"), configured)).toBeNull();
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
			"fixture", "Zürich", ["city"], { country: "Switzerland" }, 20, 0, true, 4,
		);
		expect(result).toMatchObject({
			totalHits: 1,
			facetDistribution: { type: { city: 1 } },
			groups: [{ type: "city", total: 1, hits: [{ id: entityId, title: "Zurich", _source: "typesense" }] }],
		});
	});

	it("uses Postgres autocomplete if the NAS cannot be reached", async () => {
		const fetchNas = vi.fn(async (_input: string, _init?: RequestInit) => { throw new Error("NAS offline"); });
		vi.stubGlobal("fetch", vi.fn(async (url: string) => {
			expect(new URL(url).pathname).toBe("/rest/v1/rpc/search_autocomplete");
			return Response.json([{ objectID: entityId, title: "Zurich", type: "city" }]);
		}));
		const response = await worker.fetch(new Request("https://search.queer.guide/autocomplete?search_engine=typesense", {
			method: "POST", headers: { "content-type": "application/json" }, body: '{"query":"zur"}',
		}), { ...env, TYPESENSE_NAS: { fetch: fetchNas } as unknown as Fetcher }, {} as ExecutionContext);
		expect(fetchNas).toHaveBeenCalledOnce();
		expect(JSON.parse(String(fetchNas.mock.calls[0][1]?.body)).searches[0].prefix).toBe(true);
		expect(response.status).toBe(200);
		expect(response.headers.has("X-Search-Backend")).toBe(false);
		await expect(response.json()).resolves.toMatchObject({ suggestions: [{ title: "Zurich" }] });
	});
});
