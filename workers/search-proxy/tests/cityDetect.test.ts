import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { CITY_CONNECTORS } from "../src/queryPrep";

type Rpc = { url: string; body: Record<string, unknown> };

/**
 * Drives the real worker against a fake PostgREST in which
 * search_detect_city answers `detected` (or fails when `detectFails`).
 */
async function search(body: object, opts: { detected?: string | null; detectFails?: boolean } = {}) {
	const requests: Rpc[] = [];
	const wait: Promise<unknown>[] = [];
	const kv = { get: async () => null, put: async () => undefined };
	const env = {
		SUPABASE_URL: "https://fixture.supabase.co",
		SUPABASE_SERVICE_KEY: "test",
		ALLOWED_ORIGINS: "https://queer.guide",
		EMBED_CACHE: kv,
		SESSION_CACHE: kv,
		SESSION_SIGNING_KEY: "fixture-cookie-key",
		ENABLE_RERANKER: "0",
		AI: { run: async () => ({ data: [[0.1, 0.2, 0.3]] }) },
	} as unknown as Env;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: unknown, init?: RequestInit) => {
			const url = String(input);
			const rpcBody = init?.body ? JSON.parse(String(init.body)) : {};
			requests.push({ url, body: rpcBody });
			if (url.endsWith("/rpc/search_detect_city")) {
				if (opts.detectFails) return new Response("boom", { status: 500 });
				return Response.json(opts.detected ?? null);
			}
			if (url.endsWith("/rpc/search_hybrid_by_type")) {
				const out: Record<string, unknown> = {};
				for (const t of rpcBody.p_types as string[]) out[t] = { total: 0, hits: [], filterContract: 2 };
				return Response.json(out);
			}
			if (url.endsWith("/rpc/search_hybrid")) {
				return Response.json({ total: 1, hits: [{ objectID: "v1", title: "Outside Leisure", type: "venue" }], filterContract: 2 });
			}
			return Response.json(url.endsWith("/rpc/search_facets") ? {} : []);
		}),
	);
	const response = await worker.fetch(
		new Request("https://search.queer.guide/", {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: "https://queer.guide" },
			body: JSON.stringify(body),
		}),
		env,
		{ waitUntil: (p: Promise<unknown>) => wait.push(p) } as unknown as ExecutionContext,
	);
	await Promise.all(wait);
	const data = (await response.json()) as { cityFilter?: string; code?: string };
	return { response, requests, data };
}

const hybrid = (r: Rpc[]) => r.filter(({ url }) => url.endsWith("/rpc/search_hybrid"));
const detects = (r: Rpc[]) => r.filter(({ url }) => url.endsWith("/rpc/search_detect_city"));

afterEach(() => vi.unstubAllGlobals());

describe("city named in the query becomes a filter", () => {
	it("filters every search call to the detected city and reports it", async () => {
		for (const body of [{ query: "gay sauna belfast" }, { query: "gay sauna belfast", groupBy: "type" }]) {
			const { response, requests, data } = await search(body, { detected: "Belfast" });
			expect(response.status).toBe(200);
			expect(detects(requests)).toHaveLength(1);
			expect(detects(requests)[0].body).toEqual({ p_query: "gay sauna belfast" });
			const calls = hybrid(requests);
			expect(calls.length).toBeGreaterThan(0);
			for (const c of calls) expect((c.body.p_filters as Record<string, unknown>).city).toBe("Belfast");
			expect(data.cityFilter).toBe("Belfast");
		}
	});

	it("does not filter when no city is detected, or when detection fails", async () => {
		for (const opts of [{ detected: null }, { detectFails: true }]) {
			const { response, requests, data } = await search({ query: "gay sauna" }, opts);
			expect(response.status).toBe(200);
			for (const c of hybrid(requests)) expect((c.body.p_filters as Record<string, unknown>).city).toBeUndefined();
			expect(data.cityFilter).toBeUndefined();
		}
	});

	it("'search everywhere' (cityDetect: false) skips detection and the filter", async () => {
		const { response, requests, data } = await search({ query: "gay sauna belfast", cityDetect: false }, { detected: "Belfast" });
		expect(response.status).toBe(200);
		expect(detects(requests)).toHaveLength(0);
		for (const c of hybrid(requests)) expect((c.body.p_filters as Record<string, unknown>).city).toBeUndefined();
		expect(data.cityFilter).toBeUndefined();
	});

	it("an explicit city filter wins and is not reported as detected", async () => {
		const { requests, data } = await search(
			{ query: "gay sauna belfast", filters: { city: "Dublin" } },
			{ detected: "Belfast" },
		);
		expect(detects(requests)).toHaveLength(0);
		for (const c of hybrid(requests)) expect((c.body.p_filters as Record<string, unknown>).city).toBe("Dublin");
		expect(data.cityFilter).toBeUndefined();
	});
});

describe("search_detect_city and cityFilterApplies share one connector list", () => {
	it("the latest migration's connector array equals CITY_CONNECTORS", () => {
		const dir = join(__dirname, "../../../supabase/migrations");
		const file = readdirSync(dir)
			.filter((f) => f.endsWith(".sql"))
			.sort()
			.reverse()
			.find((f) => readFileSync(join(dir, f), "utf8").includes("function public.search_detect_city("));
		expect(file).toBeTruthy();
		const sql = readFileSync(join(dir, file as string), "utf8");
		const m = sql.match(/conn as \(\s*select array\[([\s\S]*?)\]::text\[\]/);
		expect(m).toBeTruthy();
		const sqlList = [...(m as RegExpMatchArray)[1].matchAll(/'([^']*)'/g)].map((x) => x[1]).sort();
		expect(sqlList.length).toBeGreaterThan(10);
		expect(sqlList).toEqual([...CITY_CONNECTORS].sort());
	});
});
