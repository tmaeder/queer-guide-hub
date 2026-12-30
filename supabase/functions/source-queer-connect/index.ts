import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from "../_shared/supabase-client.ts";
import { withErrorReporting } from "../_shared/report-api-error.ts";
import {
  fetchQcPage,
  normalizeQc,
  preserveQcReference,
  QC_KINDS,
  type QcKind,
} from "../_shared/queer-connect.ts";

Deno.serve(withErrorReporting("source-queer-connect", async (req) => {
  if (req.method === "OPTIONS") return corsResponse(req);
  const db = getServiceClient();
  const auth = await requireInternalOrAdmin(req, db);
  if (auth instanceof Response) return auth;
  let kind: QcKind | undefined, owner: string | undefined;
  try {
    const body = await req.json().catch(() => ({}));
    const dry = body.dry_run === true, mode = body.mode ?? "collect";
    const run = body.pipeline_run_id;
    if (!dry && !run) {
      const { data, error } = await db.functions.invoke("pipeline-executor", {
        body: {
          action: "start",
          pipeline_name: "queer-connect-weekly",
          triggered_by: "source-admin",
        },
      });
      if (error) throw error;
      return jsonResponse(data, 200, req);
    }
    if (!dry && (typeof run !== "string" || !/^[0-9a-f-]{36}$/i.test(run))) {
      return errorResponse("Invalid pipeline run", 400, req);
    }
    if (dry && !body.kind) body.kind = "events";
    if (mode === "validate") {
      if (dry) {
        return jsonResponse(
          { success: true, dry_run: true, items: 0 },
          200,
          req,
        );
      }
      const { data, error } = await db.from("queer_connect_sync_cursors")
        .select("kind,run_id,status,expected_total,seen_count");
      if (error) throw error;
      if (
        QC_KINDS.some((k) =>
          !data?.some((c) =>
            c.kind === k && c.run_id === run && c.status === "completed" &&
            c.expected_total === c.seen_count
          )
        )
      ) throw new Error("Source coverage is incomplete; application blocked");
      return jsonResponse(
        {
          success: true,
          items: data?.reduce((n, c) => n + c.seen_count, 0),
          coverage: data,
        },
        200,
        req,
      );
    }
    if (mode === "apply") {
      if (dry) {
        return jsonResponse(
          { success: true, dry_run: true, items: 0 },
          200,
          req,
        );
      }
      const { data: cursors, error: coverageError } = await db.from(
        "queer_connect_sync_cursors",
      ).select("kind,run_id,status,expected_total,seen_count");
      if (coverageError) throw coverageError;
      if (
        QC_KINDS.some((k) =>
          !cursors?.some((c) =>
            c.kind === k && c.run_id === run && c.status === "completed" &&
            c.expected_total === c.seen_count
          )
        )
      ) {
        throw new Error(
          "Application requires complete collection for this run",
        );
      }
      let items = 0, updated = 0, review = 0;
      for (;;) {
        const { data, error } = await db.rpc("queer_connect_apply", {
          p_run: run,
          p_limit: 100,
        });
        if (error) throw error;
        items += data.items;
        updated += data.updated;
        review += data.review;
        if (!data.remaining) break;
        if (!data.items) {
          throw new Error(
            "Pending source records are locked by another applier",
          );
        }
      }
      const { data: source, error: statsError } = await db.from(
        "ingestion_sources",
      )
        .select("config,total_items_fetched").eq("slug", "queer-connect")
        .single();
      if (statsError) throw statsError;
      const sourceTotal = cursors.reduce((sum, c) => sum + c.seen_count, 0);
      const alreadyCounted = source.config?.last_completed_run_id === run;
      const { error: sourceError } = await db.from("ingestion_sources").update({
        total_items_fetched: (source.total_items_fetched ?? 0) +
          (alreadyCounted ? 0 : sourceTotal),
        config: {
          ...(source.config ?? {}),
          last_completed_run_id: run,
          last_coverage: Object.fromEntries(
            cursors.map((c) => [c.kind, c.seen_count]),
          ),
        },
        last_run_at: new Date().toISOString(),
        last_success_at: new Date().toISOString(),
        last_error: null,
      }).eq("slug", "queer-connect");
      if (sourceError) throw sourceError;
      return jsonResponse({ success: true, items, updated, review }, 200, req);
    }
    if (mode !== "collect" || !QC_KINDS.includes(body.kind)) {
      return errorResponse("Invalid source mode or kind", 400, req);
    }
    kind = body.kind;
    if (dry) {
      const p = await fetchQcPage(kind!, 1);
      return jsonResponse(
        {
          success: true,
          dry_run: true,
          items: p.records.length,
          source_total: p.total,
          pages: p.pages,
          preview: p.records.slice(0, 2).map((r) => normalizeQc(kind!, r)),
        },
        200,
        req,
      );
    }
    owner = crypto.randomUUID();
    const { data: cursor, error: claimError } = await db.rpc(
      "queer_connect_claim",
      { p_kind: kind, p_run: run, p_owner: owner },
    );
    if (claimError) throw claimError;
    if (cursor.done) {
      return jsonResponse(
        {
          success: true,
          items: 0,
          resumed: true,
          total: cursor.expected_total,
        },
        200,
        req,
      );
    }
    let page = cursor.next_page, items = 0, pages = 0;
    const started = Date.now();
    const yieldBatch = async (nextPage: number) => {
      const { error } = await db.from("queer_connect_sync_cursors")
        .update({ lease_until: null }).eq("kind", kind!).eq("owner", owner);
      if (error) throw error;
      return jsonResponse(
        {
          success: true,
          items,
          has_more: true,
          cursor: { page: nextPage, scan_id: cursor.scan_id },
        },
        200,
        req,
      );
    };
    for (;;) {
      let p;
      try {
        p = await fetchQcPage(
          kind!,
          page,
          fetch,
          undefined,
          Math.max(1, 105000 - (Date.now() - started)),
        );
      } catch (fetchError) {
        if (!items) throw fetchError;
        // Successful page commits are real progress. Checkpoint them in the
        // executor before retrying the first uncollected page next invocation.
        console.warn("Queer Connect yielding partial batch", kind, page);
        return await yieldBatch(page);
      }
      if (page === 1 && p.total === 0) {
        const { count, error } = await db.from("queer_connect_source_records")
          .select("source_id", { count: "exact", head: true }).eq(
            "kind",
            kind!,
          );
        if (error) throw error;
        if (count) {
          throw new Error(
            "Unexpected empty source; existing records retained for review",
          );
        }
      }
      let normalized = p.records.map((raw) => normalizeQc(kind!, raw));
      if (kind === "venues") {
        const { data: known, error } = await db.from(
          "queer_connect_source_records",
        )
          .select("source_id,targets,normalized_data").in(
            "source_id",
            normalized.map((n) => n.sourceId),
          );
        if (error) throw error;
        normalized = normalized.map((n) => {
          const prior = known?.find((r) =>
            r.source_id === n.sourceId && !r.targets.length
          );
          return prior
            ? preserveQcReference(n, prior.normalized_data ?? {})
            : n;
        });
      }
      const { data, error } = await db.rpc("queer_connect_stage_page", {
        p_kind: kind,
        p_run: run,
        p_owner: owner,
        p_page: page,
        p_total: p.total,
        p_pages: p.pages,
        p_items: p.records.map((raw, index) => ({
          raw,
          normalized: normalized[index],
        })),
      });
      if (error) throw error;
      items += data.items;
      if (data.done) {
        return jsonResponse(
          {
            success: true,
            items,
            has_more: false,
            source_total: data.total,
            resumed_from_page: cursor.next_page,
          },
          200,
          req,
        );
      }
      pages++;
      if (pages < 4 && Date.now() - started < 45000) {
        page = data.next_page;
        continue;
      }
      return await yieldBatch(data.next_page);
    }
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
      ? String(error.message)
      : String(error);
    if (kind && owner) {
      const reset =
        /totals changed|duplicate source identity|incomplete source coverage/
          .test(message);
      const patch = reset
        ? { status: "idle", lease_until: null, error_message: message }
        : { status: "failed", lease_until: null, error_message: message };
      const { error: stateError } = await db.from("queer_connect_sync_cursors")
        .update(patch).eq("kind", kind).eq("owner", owner);
      if (stateError) {
        console.error("Queer Connect checkpoint failure", stateError.message);
      }
    }
    console.error("Queer Connect import failed", message);
    return errorResponse("queer_connect_import_failed", 500, req);
  }
}));
