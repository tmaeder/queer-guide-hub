import { afterEach, describe, expect, it, vi } from "vitest";
import { algoliaSearch, pilotKey } from "../src/algolia";
import { supportsPilotFilters } from "../src/pilotSearch";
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
		vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
			const url = new URL(input);
			if (url.hostname === "l47zvl9s8n-dsn.algolia.net") return Response.json({ results: [{ hits: [hit], nbHits: 1 }] });
			if (url.pathname === "/rest/v1/search_documents") return Response.json([]);
			expect(url.pathname).toBe("/rest/v1/rpc/search_autocomplete");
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

it.each([true, false])("keeps city search semantics with the pilot, cityDetect=%s", async (cityDetect) => {
  const eventId = "00000000-0000-0000-0000-000000000001";
  const eventObjectID = `event:${eventId}`;
  const searchFilters: string[] = [];
  const pending: Promise<unknown>[] = [];
  const kv = { get: async () => null, put: async () => undefined };
  const env = {
    ALGOLIA_PILOT: JSON.stringify({ key: "fixture", expires: "2099-01-01" }),
    SUPABASE_URL: "https://fixture.supabase.co",
    SUPABASE_SERVICE_KEY: "fixture",
    ALLOWED_ORIGINS: "https://queer.guide",
    SESSION_CACHE: kv,
    EMBED_CACHE: kv,
  } as unknown as Env;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/rpc/search_detect_city") return Response.json("Belfast");
    if (url.hostname === "l47zvl9s8n-dsn.algolia.net") {
      const { requests } = JSON.parse(String(init?.body));
      searchFilters.push(...requests.map((request: { filters: string }) => request.filters));
      return Response.json({ results: requests.map(() => ({
        hits: [{ objectID: eventObjectID, entityId: eventId, type: "event", title: "Belfast example" }],
        nbHits: 1,
      })) });
    }
    if (url.pathname === "/rest/v1/search_documents") return Response.json([{ doc_id: eventObjectID }]);
    return Response.json([]);
  }));
  const response = await worker.fetch(
    new Request("https://search.queer.guide/?search_engine=algolia", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://queer.guide" },
      body: JSON.stringify({ query: "drag show Belfast", filters: { types: ["event"] }, cityDetect }),
    }),
    env,
    { waitUntil: (promise: Promise<unknown>) => pending.push(promise) } as unknown as ExecutionContext,
  );
  await Promise.all(pending);
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Search-Backend")).toBe("algolia");
  const data = await response.json() as { cityFilter?: string };
  expect(searchFilters.some((filters) => filters.includes('city:"Belfast"'))).toBe(cityDetect);
  expect(data.cityFilter).toBe(cityDetect ? "Belfast" : undefined);
});
