import assert from "node:assert/strict";
import { test } from "node:test";
import { runEventLifecycle } from "./index.ts";

const env = { SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "test" };

test("writes a dry-run report before applying only its candidates", async (t) => {
  const requests = t.mock.method(globalThis, "fetch", async (url) =>
    String(url).endsWith("/preview_event_lifecycle")
      ? Response.json([{ report_id: "report", candidates_count: 3 }])
      : Response.json(2));
  assert.deepEqual(await runEventLifecycle({ ...env, EVENT_LIFECYCLE_APPLY: "true" }), { candidates: 3, archived: 2 });
  assert.equal(requests.mock.calls.length, 2);
  assert.match(String(requests.mock.calls[0].arguments[0]), /preview_event_lifecycle$/);
  assert.match(String(requests.mock.calls[1].arguments[0]), /apply_event_lifecycle$/);
  assert.deepEqual(JSON.parse(String(requests.mock.calls[1].arguments[1]?.body)), { p_report_id: "report", p_apply: true });
});

test("defaults to preview and stops on a failed preview", async (t) => {
  const requests = t.mock.method(globalThis, "fetch", async () => Response.json([{ report_id: "report", candidates_count: 3 }]));
  assert.deepEqual(await runEventLifecycle(env), { candidates: 3, archived: 0 });
  assert.equal(requests.mock.calls.length, 1);
  requests.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(runEventLifecycle({ ...env, EVENT_LIFECYCLE_APPLY: "true" }), /preview_event_lifecycle returned HTTP 503/);
  assert.equal(requests.mock.calls.length, 2);
});
