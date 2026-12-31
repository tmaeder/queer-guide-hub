import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { directoryScopeRequiresLiveRead } from "../src/directorySearch";

const id = "11111111-1111-4111-8111-111111111111";
const hidden = "22222222-2222-4222-8222-222222222222";
afterEach(() => vi.unstubAllGlobals());

async function request(path: string, body: object, opts: { fail?: boolean; auth?: boolean } = {}) {
	const calls: { path: string; body: Record<string, unknown> }[] = [];
	const wait: Promise<unknown>[] = [];
	const kv = { get: async () => null, put: async () => undefined };
	// A stale external snapshot could contain a hidden hit on another page OR
	// only aggregate counts. It must not even be called for directory scopes.
	const nas = vi.fn(async () => Response.json({ results: [{ found: 999, hits: [{
		document: { id: `venue:${hidden}`, entityId: hidden, type: "venue", title: "Hidden fixture" },
	}], facet_counts: [{ field_name: "category", counts: [{ value: "hidden", count: 999 }] }] }] }));
	const hit = { objectID: id, type: "venue", title: "Visible fixture", category: "bar" };
	vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
		const u = new URL(input), payload = init?.body ? JSON.parse(String(init.body)) : {};
		calls.push({ path: u.pathname, body: payload });
		if (u.pathname === "/auth/v1/user") return Response.json({ id });
		if (u.hostname.includes("algolia")) throw new Error("External snapshot should not be consulted");
		if (u.pathname.endsWith("/search_detect_city")) return Response.json(null);
		if (u.pathname.endsWith("/search_hybrid")) return opts.fail ? new Response("Unavailable", { status: 503 }) : Response.json({ total: 1, filterContract: 2, hits: [hit] });
		if (u.pathname.endsWith("/search_facets")) return opts.fail ? new Response("Unavailable", { status: 503 }) : Response.json({ type: { venue: 1 }, category: { bar: 1 } });
		if (u.pathname.endsWith("/search_autocomplete") || u.pathname.endsWith("/related_entities")) return Response.json([hit]);
		return Response.json([]);
	}));
	const env = {
		SUPABASE_URL: "https://fixture.supabase.co", SUPABASE_SERVICE_KEY: "test",
		ALLOWED_ORIGINS: "https://queer.guide", EMBED_CACHE: kv, SESSION_CACHE: kv,
		TYPESENSE_NAS: { fetch: nas }, TYPESENSE_PUBLIC_KEY: "fixture", TYPESENSE_MEMBER_KEY: "fixture",
		TYPESENSE_GATED_FIELD: "1", TYPESENSE_SEMANTIC_KEY: "fixture", TYPESENSE_CONVERSATION_MODEL: "fixture",
		ALGOLIA_PILOT: JSON.stringify({ key: "fixture", expires: "2099-01-01" }),
		ENABLE_RERANKER: "0", AI: { run: async () => ({ data: [[0.1, 0.2, 0.3]] }) },
	} as unknown as Env;
	const response = await worker.fetch(new Request(`https://search.queer.guide${path}`, {
		method: "POST", headers: { "content-type": "application/json", Origin: "https://queer.guide",
			...(opts.auth ? { Authorization: "Bearer fixture-token" } : {}) },
		body: JSON.stringify(body),
	}), env, { waitUntil: (p: Promise<unknown>) => wait.push(p) } as unknown as ExecutionContext);
	await Promise.all(wait);
	return { response, data: await response.json() as Record<string, unknown>, nas, calls };
}

describe("directory snapshot parity", () => {
	it("uses the live path for every directory-capable scope, including empty or mixed", () => {
		for (const types of [undefined, null, [], ["venue"], ["organization"], ["venues","event"], ["city","organizations"]])
			expect(directoryScopeRequiresLiveRead(types)).toBe(true);
		for (const types of [["event"], ["city","personality"], ["hotel","guide"]])
			expect(directoryScopeRequiresLiveRead(types)).toBe(false);
	});
	it.each([undefined, ["venue"], ["organization","event"]])("returns authoritative hits and totals for scope %j", async (types) => {
		const { response, data, nas, calls } = await request("/?search_engine=typesense", { query: "fixture", ...(types ? { filters: { types } } : {}) });
		expect(response.status).toBe(200);
		expect(nas).not.toHaveBeenCalled();
		expect(calls.some(x => x.path.endsWith("/search_hybrid"))).toBe(true);
		expect(data.totalHits).toBe(1);
		expect(JSON.stringify(data)).not.toContain(hidden);
		expect(JSON.stringify(data)).not.toContain("999");
	});
	it("fails closed when the authoritative mixed search fails", async () => {
		const { response, data, nas } = await request("/?search_engine=typesense", { query: "fixture" }, { fail: true });
		expect(response.status).toBe(503);
		expect(nas).not.toHaveBeenCalled();
		expect(data).not.toHaveProperty("hits");
		expect(JSON.stringify(data)).not.toContain("999");
	});
	it("keeps authenticated gated-content semantics on the live browse path", async () => {
		const { response, calls, nas } = await request("/", { query: "", filters: { types: ["venue"], categories: ["bar"] } }, { auth: true });
		expect(response.status).toBe(200);
		expect(nas).not.toHaveBeenCalled();
		expect(calls.find(x => x.path.endsWith("/search_hybrid"))?.body.p_filters).toMatchObject({ include_gated: true });
	});
	it("never returns stale external facets for a directory prefix facet query", async () => {
		const { response, data, nas } = await request("/", { query: "fixture", facetQuery: { field: "city", q: "vi" }, filters: { types: ["venue"] } });
		expect(response.status).toBe(200);
		expect(data).toMatchObject({ facetDistribution: {}, facetQueryUnsupported: true });
		expect(nas).not.toHaveBeenCalled();
	});
	it("routes mixed autocomplete to the live RPC", async () => {
		const { response, data, calls, nas } = await request("/autocomplete", { query: "fi" });
		expect(response.status).toBe(200);
		expect(calls.some(x => x.path.endsWith("/search_autocomplete"))).toBe(true);
		expect(nas).not.toHaveBeenCalled();
		expect(data.suggestions).toMatchObject([{ title: "Visible fixture" }]);
	});
	it("uses the live related-seed check even with an unaffected result scope", async () => {
		const { response, calls, nas } = await request("/similar?search_engine=typesense", { entity_type: "venue", entity_id: hidden, content_types: ["city"] });
		expect(response.status).toBe(200);
		expect(calls.some(x => x.path.endsWith("/related_entities"))).toBe(true);
		expect(nas).not.toHaveBeenCalled();
	});
	it("returns the existing unavailable response for fresh mixed conversation without a live alternative", async () => {
		const { response, nas } = await request("/conversation", { query: "fixture", types: ["venue"] }, { auth: true });
		expect(response.status).toBe(503);
		expect(nas).not.toHaveBeenCalled();
	});
});
