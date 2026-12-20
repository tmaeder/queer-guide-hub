import { DEFAULT_EMBED_MODEL } from "./ai";
import type { Env } from "./index";
import { SEMANTIC_COLLECTION } from "./typesense";
import { withTypesenseSyncStep } from "./typesenseSyncStep";

interface Change {
	revision: string;
	doc_id: string;
	title: string | null;
	embedding: string | null;
	embedding_text: string | null;
}

export async function syncTypesenseSemantic(env: Env) {
	const { TYPESENSE_NAS: nas, TYPESENSE_VECTOR_SYNC_KEY: key, SUPABASE_URL: source } = env;
	if (!nas || !key) return;
	const headers = {
		apikey: env.SUPABASE_SERVICE_KEY,
		authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
		"content-type": "application/json",
	};
	const changes = await withTypesenseSyncStep("semantic queue claim", async () => {
		const claimed = await fetch(`${source}/rest/v1/rpc/claim_typesense_semantic_changes`, {
			method: "POST", headers, body: "{}", signal: AbortSignal.timeout(5000),
		});
		if (!claimed.ok) throw new Error(`Typesense semantic claim HTTP ${claimed.status}`);
		return claimed.json<Change[]>();
	});
	if (changes.some(({ revision, doc_id }) => !/^[0-9]+$/.test(revision) || !/^[a-z_]+:[a-f0-9-]{36}$/.test(doc_id))) {
		throw new Error("Invalid Typesense semantic claim");
	}
	const active = changes.filter(({ title }) => title !== null);
	const removed = changes.filter(({ title }) => title === null);
	const vectors = new Map<string, number[]>();
	for (const change of active) {
		if (change.embedding) vectors.set(change.doc_id, JSON.parse(change.embedding));
	}
	const missing = active.filter(({ embedding_text }) => embedding_text !== null);
	for (let offset = 0; offset < missing.length; offset += 12) {
		const batch = missing.slice(offset, offset + 12);
		const response = await withTypesenseSyncStep("semantic embedding generation", () =>
			env.AI.run(DEFAULT_EMBED_MODEL, { text: batch.map(({ embedding_text }) => embedding_text!) }));
		if (!("data" in response) || !response.data || response.data.length !== batch.length) {
			throw new Error("Incomplete Typesense embedding batch");
		}
		const batchVectors = response.data;
		batch.forEach(({ doc_id }, i) => vectors.set(doc_id, batchVectors[i]));
	}
	const documents = `http://qg-typesense.internal:8108/collections/${SEMANTIC_COLLECTION}/documents`;
	const auth = { "x-typesense-api-key": key };
	const completed: string[] = [];
	if (active.length) {
		const data = active.flatMap(({ doc_id, title, revision }) => {
			const embedding = vectors.get(doc_id);
			if (!embedding || !Array.isArray(embedding) || embedding.length !== 1024 || !embedding.every(Number.isFinite)) return [];
			return [{ revision, row: JSON.stringify({ id: doc_id.replace(":", "-"), document_id: doc_id, title, embedding })
				.replace(/[^\x20-\x7e]/g, (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0")) }];
		});
		if (data.length) {
			const body = await withTypesenseSyncStep("semantic document upsert", async () => {
				const response = await nas.fetch(`${documents}/import?action=upsert`, {
					method: "POST", headers: { ...auth, "content-type": "text/plain" },
					body: data.map(({ row }) => row).join("\n") + "\n", signal: AbortSignal.timeout(10000),
				});
				if (!response.ok) throw new Error(`Typesense semantic import HTTP ${response.status}`);
				return response.text();
			});
			const receipt = body.trim().split("\n").map((line) => JSON.parse(line));
			if (receipt.length !== data.length) throw new Error("Incomplete Typesense semantic import receipt");
			receipt.forEach((row, i) => { if (row.success === true) completed.push(data[i].revision); });
		}
	}
	if (removed.length) {
		const url = new URL(documents);
		url.searchParams.set("filter_by", `id:=[${removed.map(({ doc_id }) => doc_id.replace(":", "-")).join(",")}]`);
		const response = await withTypesenseSyncStep("semantic document delete", () => nas.fetch(url.toString(), {
			method: "DELETE", headers: auth, signal: AbortSignal.timeout(4000),
		}));
		if (!response.ok) throw new Error(`Typesense semantic delete HTTP ${response.status}`);
		completed.push(...removed.map(({ revision }) => revision));
	}
	if (completed.length) {
		const url = new URL(`${source}/rest/v1/typesense_semantic_changes`);
		url.searchParams.set("revision", `in.(${completed.join(",")})`);
		const response = await withTypesenseSyncStep("semantic queue acknowledgement", () => fetch(url, {
			method: "DELETE", headers, signal: AbortSignal.timeout(5000),
		}));
		if (!response.ok) throw new Error(`Typesense semantic acknowledgement HTTP ${response.status}`);
	}
	if (completed.length < changes.length) throw new Error("Some Typesense semantic changes were rejected");
}
