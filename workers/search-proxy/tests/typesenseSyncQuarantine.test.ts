import { afterEach, describe, expect, it, vi } from "vitest";
import { syncTypesense } from "../src/typesenseSync";

const id = (n: number) => `venue:00000000-0000-0000-0000-00000000000${n}`;
const change = (n: number) => ({ revision: String(n), doc_id: id(n), document: { id: id(n), title: `T${n}`, type: "venue" } });

function setup(importResults: object[], rejectStatus = 200) {
	const calls: { url: string; body?: string; method?: string }[] = [];
	const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
		const u = String(url);
		calls.push({ url: u, body: init?.body as string, method: init?.method });
		if (u.endsWith("/rpc/claim_typesense_search_changes")) return Response.json([change(1), change(2)]);
		if (u.endsWith("/rpc/record_typesense_search_rejections")) return new Response("1", { status: rejectStatus });
		return new Response(null, { status: 204 }); // acknowledgement DELETE
	});
	vi.stubGlobal("fetch", fetchMock);
	const nas = { fetch: vi.fn(async () => new Response(importResults.map((r) => JSON.stringify(r)).join("\n"))) };
	const env = { TYPESENSE_NAS: nas, TYPESENSE_SYNC_KEY: "k", SUPABASE_URL: "https://db", SUPABASE_SERVICE_KEY: "s" };
	return { calls, run: () => syncTypesense(env as never) };
}

afterEach(() => vi.unstubAllGlobals());

describe("typesense sync rejections", () => {
	it("records a rejected document instead of failing the cron, and acks the rest", async () => {
		const { calls, run } = setup([{ success: true }, { success: false, error: "Field `title` bad" }]);
		await expect(run()).resolves.toBeUndefined();
		const ack = calls.find((c) => c.method === "DELETE");
		expect(decodeURIComponent(ack!.url)).toContain("revision=in.(1)");
		const record = calls.find((c) => c.url.endsWith("record_typesense_search_rejections"));
		expect(JSON.parse(record!.body!)).toEqual({ p_rejections: [{ revision: "2", error: "Field `title` bad" }] });
	});

	it("fails loudly when the rejection cannot be recorded", async () => {
		const { run } = setup([{ success: true }, { success: false, error: "x" }], 500);
		await expect(run()).rejects.toThrow(/rejection record HTTP 500/);
	});

	it("does not touch the rejection RPC when every import succeeds", async () => {
		const { calls, run } = setup([{ success: true }, { success: true }]);
		await run();
		expect(calls.some((c) => c.url.includes("record_typesense_search_rejections"))).toBe(false);
	});
});
