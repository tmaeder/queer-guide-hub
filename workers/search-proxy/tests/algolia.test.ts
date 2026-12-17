import { afterEach, describe, expect, it, vi } from "vitest";
import { algoliaSearch, pilotKey, supportsPilotFilters } from "../src/algolia";
import worker, { type Env } from "../src/index";

const env = {
	ALGOLIA_PILOT: JSON.stringify({ key: "test-search-key", expires: "2099-01-01" }),
	SUPABASE_URL: "https://example.supabase.co",
	SUPABASE_SERVICE_KEY: "test-service-key",
	SESSION_CACHE: { get: async () => null, put: async () => {} },
} as unknown as Env;
const entityId = "00000000-0000-0000-0000-000000000001";
const objectID = `city:${entityId}`;
const hit = { objectID, entityId, type: "city", title: "Zurich" };

afterEach(() => vi.unstubAllGlobals());

describe("Algolia pilot", () => {
	it("requires opt-in and an unexpired key", () => {
		const trial = new Request("https://search.queer.guide/search?search_engine=algolia");
		expect(pilotKey(trial, env)).toBe("test-search-key");
		expect(pilotKey(new Request("https://search.queer.guide/search"), env)).toBeNull();
		expect(pilotKey(trial, { ...env, ALGOLIA_PILOT: '{"key":"test","expires":"2000-01-01"}' })).toBeNull();
		expect(supportsPilotFilters({ tags: ["leather"] }, 20, 0)).toBe(false);
		expect(supportsPilotFilters({}, 20, 50)).toBe(false);
	});

	it("batches grouped search, validates public IDs and preserves the entity ID", async () => {
		const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
			if (typeof url !== "string") {
				expect(url.searchParams.get("safety_gated")).toBe("is.false");
				expect(url.searchParams.get("doc_id")).toBe(`in.(${objectID})`);
				return Response.json([{ doc_id: objectID }]);
			}
			const { requests } = JSON.parse(String(init?.body));
			expect(requests).toHaveLength(2);
			expect(requests[0]).toMatchObject({ analytics: false, clickAnalytics: false, query: "zurich" });
			expect(requests[0].filters).toContain('country:"Switzerland"');
			return Response.json({ results: [
				{ hits: [hit], nbHits: 1, facets: { type: { city: 1 } } },
				{ hits: [hit], nbHits: 1 },
			] });
		});
		vi.stubGlobal("fetch", fetchMock);
		const response = await algoliaSearch(env, "test", "zurich", ["city"], { country: "Switzerland" }, 20, 0, true, 4);
		expect(response).toMatchObject({
			totalHits: 1, facetDistribution: { type: { city: 1 } },
			groups: [{ type: "city", total: 1, hits: [{ id: entityId, title: "Zurich", _source: "algolia" }] }],
		});
	});

	it("falls back to Postgres autocomplete when an indexed hit becomes gated", async () => {
		vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => {
			if (String(url).includes("algolia.net")) return Response.json({ results: [{ hits: [hit], nbHits: 1 }] });
			if (String(url).includes("search_documents")) return Response.json([]);
			expect(String(url)).toContain("search_autocomplete");
			return Response.json([{ objectID: entityId, title: "Basel", type: "city" }]);
		}));
		const response = await worker.fetch(
			new Request("https://search.queer.guide/autocomplete?search_engine=algolia", {
				method: "POST", headers: { "Content-Type": "application/json" }, body: '{"query":"zur"}',
			}),
			env,
			{} as ExecutionContext,
		);
		expect(response.status).toBe(200);
		expect(response.headers.has("X-Search-Backend")).toBe(false);
		await expect(response.json()).resolves.toMatchObject({ suggestions: [{ title: "Basel" }] });
	});
});
