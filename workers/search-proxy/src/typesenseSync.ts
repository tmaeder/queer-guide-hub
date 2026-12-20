import type { Env } from "./index";
import { PUBLIC_COLLECTION } from "./typesense";
import { advancedDocument } from "./typesenseStructured";
import { withTypesenseSyncStep } from "./typesenseSyncStep";

interface Change {
	revision: string;
	doc_id: string;
	document: { id: string; title: string; type: string; city_key?: string } | null;
}

export async function syncTypesense(env: Env) {
	const { TYPESENSE_NAS: nas, TYPESENSE_SYNC_KEY: key, SUPABASE_URL: source } = env;
	if (!nas || !key) return;

	const headers = {
		apikey: env.SUPABASE_SERVICE_KEY,
		authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
		"content-type": "application/json",
	};
	const changes = await withTypesenseSyncStep("public queue claim", async () => {
		const claimed = await fetch(`${source}/rest/v1/rpc/claim_typesense_search_changes`, {
			method: "POST", headers, body: "{}", signal: AbortSignal.timeout(5000),
		});
		if (!claimed.ok) throw new Error(`Typesense sync claim HTTP ${claimed.status}`);
		return claimed.json<Change[]>();
	});
	if (changes.some(({ revision, doc_id, document }) =>
		!/^[0-9]+$/.test(revision) || !/^[a-z_]+:[a-f0-9-]{36}$/.test(doc_id)
		|| (document && (document.id !== doc_id || typeof document.title !== "string")))) {
		throw new Error("Invalid Typesense sync claim");
	}
	const imported = changes.filter((change) => change.document !== null);
	const deleted = changes.filter((change) => change.document === null);
	const completed: string[] = [];
	const rejected: { revision: string; error: string }[] = [];
	const documents = `http://qg-typesense.internal:8108/collections/${PUBLIC_COLLECTION}/documents`;
	const auth = { "x-typesense-api-key": key };
	if (imported.length) {
		const data = imported.map(({ document }) => {
			if (document?.type === "city") {
				document.city_key = document.title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
			}
			if (document) advancedDocument(document);
			return JSON.stringify(document).replace(/[^\x20-\x7e]/g, (char) =>
				"\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
		}).join("\n");
		const receipt = await withTypesenseSyncStep("public document upsert", async () => {
			const response = await nas.fetch(`${documents}/import?action=upsert`, {
				method: "POST",
				headers: { ...auth, "content-type": "text/plain" },
				body: data + "\n",
				signal: AbortSignal.timeout(8000),
			});
			if (!response.ok) throw new Error(`Typesense sync import HTTP ${response.status}`);
			return response.text();
		});
		const results = receipt.trim().split("\n").map((line: string) => JSON.parse(line));
		if (results.length !== imported.length) throw new Error("Incomplete Typesense import receipt");
		results.forEach((result, i) => {
			if (result.success === true) completed.push(imported[i].revision);
			else rejected.push({ revision: imported[i].revision, error: String(result.error ?? "rejected") });
		});
	}
	// Split deletes to keep URLs short even during a bulk safety or closure change.
	for (let start = 0; start < deleted.length; start += 60) {
		const batch = deleted.slice(start, start + 60);
		const url = new URL(documents);
		url.searchParams.set("filter_by", `id:=[${batch.map(({ doc_id }) => `\`${doc_id}\``).join(",")}]`);
		const response = await withTypesenseSyncStep("public document delete", () => nas.fetch(url.toString(), {
			method: "DELETE", headers: auth, signal: AbortSignal.timeout(4000),
		}));
		if (!response.ok) throw new Error(`Typesense sync delete HTTP ${response.status}`);
		completed.push(...batch.map(({ revision }) => revision));
	}
	if (completed.length) {
		// A concurrent source change has a new revision and survives this acknowledgement.
		const url = new URL(`${source}/rest/v1/typesense_search_changes`);
		url.searchParams.set("revision", `in.(${completed.join(",")})`);
		const response = await withTypesenseSyncStep("public queue acknowledgement", () => fetch(url, {
			method: "DELETE", headers, signal: AbortSignal.timeout(5000),
		}));
		if (!response.ok) throw new Error(`Typesense sync acknowledgement HTTP ${response.status}`);
	}
	// A document Typesense rejects is charged one attempt and backs off; the
	// fifth rejection quarantines it (see 99991797679112). Recording it is the
	// handling, so the cron does not fail and the semantic sync still runs.
	if (rejected.length) {
		const response = await withTypesenseSyncStep("public rejection record", () =>
			fetch(`${source}/rest/v1/rpc/record_typesense_search_rejections`, {
				method: "POST", headers, body: JSON.stringify({ p_rejections: rejected }), signal: AbortSignal.timeout(5000),
			}));
		if (!response.ok) throw new Error(`Typesense sync rejection record HTTP ${response.status}`);
		console.warn(`Typesense rejected ${rejected.length} document(s): ${rejected[0].error}`);
	}
	if (completed.length + rejected.length < changes.length) throw new Error("Some Typesense sync records were not applied");
}
