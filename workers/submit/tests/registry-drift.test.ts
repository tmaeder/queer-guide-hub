import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ALLOWED, buildSubmissionRow } from "../src/supabase";

/**
 * Drift checks. The worker keeps manual mirrors of values something else owns:
 *   1) `ALLOWED` — CHECK-constraint values on community_submissions
 *   2) the `content_type` vocabulary the ingestion bridge understands
 *
 * Both are easy to forget to update. These tests parse the source-of-truth
 * files on disk and fail if the mirrors fall out of sync. They run with
 * the rest of the suite (no DB connection needed) so drift is caught in
 * CI on every PR.
 *
 * WHAT CHANGED AND WHY. These tests used to assert that every `content_type`
 * the worker emits is a key in the HUB's `src/config/submissionRegistry.ts`.
 * That was never the real contract and it broke the moment the hub dropped a
 * form type: `submissionRegistry` is the configuration for the hub's own
 * multi-step FORMS — which fields to render in which step — and this worker
 * never renders a form. It POSTs straight to `community_submissions` over
 * PostgREST. A hub form type and a worker content type are independent
 * vocabularies that happened to overlap.
 *
 * The contract that actually matters downstream is the BRIDGE:
 * `source-community-submissions` maps `content_type` -> `target_table` and
 * stages the row into `ingestion_staging`. A `content_type` absent from that
 * map is silently never ingested. So that is what is asserted here, and it is
 * strictly stronger than the old check — it proves the row reaches a real
 * pipeline target rather than merely that some form exists for it.
 */

const BRIDGE_FILE = resolve(
  __dirname,
  "../../../supabase/functions/source-community-submissions/index.ts",
);

/** Keys of `TARGET_TABLE` in the ingestion bridge — the content types that stage. */
function readBridgeContentTypes(): string[] {
  const src = readFileSync(BRIDGE_FILE, "utf8");
  const block = src.match(/const TARGET_TABLE[^=]*=\s*{([\s\S]*?)}/);
  if (!block) throw new Error("TARGET_TABLE block not found in bridge source");
  const body = block[1] ?? "";
  const keys: string[] = [];
  for (const line of body.split("\n")) {
    const m = line.match(/^\s*([a-zA-Z_]\w*)\s*:/);
    if (m && m[1]) keys.push(m[1]);
  }
  return keys.sort();
}

describe("ingestion bridge drift", () => {
  it("parses a non-empty TARGET_TABLE from the bridge", () => {
    // Positive control. The regex below returning [] would make every
    // `toContain` assertion below fail loudly, but a future refactor that
    // makes it match an EMPTY block would make them pass vacuously.
    const types = readBridgeContentTypes();
    expect(types.length).toBeGreaterThanOrEqual(5);
    expect(types).toContain("venue");
  });

  it("every content_type the worker emits is stageable by the bridge", () => {
    const stageable = readBridgeContentTypes();
    const entityTypes = ["venue", "event", "stay", "marketplace_item", "news_article", "organization", "place"] as const;
    for (const e of entityTypes) {
      const row = buildSubmissionRow({
        userId: "u-1",
        body: {
          entity_type: e,
          raw_data: { name: "x" },
          source_url: "https://example.com/x",
        },
      });
      expect(stageable, `entity_type "${e}" -> content_type "${row.content_type}"`).toContain(
        row.content_type,
      );
    }
  });

  it("the unknown-entity fallback is deliberately NOT stageable", () => {
    // `mapEntityToContentType` returns "feedback" for an entity type it does
    // not recognise. That is intentional triage, not ingestion: such a row
    // lands on the feedback board for a human instead of being guessed into a
    // content table. It must therefore stay absent from TARGET_TABLE — if it
    // ever appears there, unrecognised scrapes start silently becoming
    // directory entities.
    const row = buildSubmissionRow({
      userId: "u-1",
      body: {
        entity_type: "something_the_worker_has_never_heard_of",
        raw_data: { name: "x" },
        source_url: "https://example.com/x",
      },
    });
    expect(row.content_type).toBe("feedback");
    expect(readBridgeContentTypes()).not.toContain("feedback");
  });
});

describe("ALLOWED constraint mirrors", () => {
  // Sentinel test — if you add a new field whose values are CHECK-constrained
  // in the DB, add it to `ALLOWED` in src/supabase.ts and to this list. The
  // existing buildSubmissionRow tests already assert each emitted value is
  // inside its set; this test just ensures `ALLOWED` itself stays exhaustive
  // for the columns we currently insert.
  it("covers every constrained column that buildSubmissionRow emits", () => {
    const row = buildSubmissionRow({
      userId: "u-1",
      body: {
        entity_type: "venue",
        raw_data: { name: "x" },
        source_url: "https://example.com/x",
      },
    });
    const constrainedColumns: Array<keyof typeof ALLOWED> = [
      "feedback_status", "sub_source_type", "platform", "media_processing_status",
    ];
    for (const col of constrainedColumns) {
      const value = row[col as keyof typeof row];
      expect(value).toBeTruthy();
      expect(ALLOWED[col]).toContain(value as never);
    }
  });
});
