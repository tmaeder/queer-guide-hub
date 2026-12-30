import { isRssPodcastCapture, settledRssPodcastCaptures } from './rss-podcast-capture-replay.ts';
import { flagSeriesAnomalies } from './series-anomaly.ts';
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';
import { validateEventSourceContract } from './event-source-contract.ts';
import { warmImagesInBackground } from './r2-mirror-warm.ts';

// ============================================================
// Source Adapter Interface — standard contract for all data sources
// ============================================================

export interface AdapterConfig {
  batchSize: number;
  offset?: number;
  filters?: Record<string, unknown>;
  apiKey?: string;
  dryRun?: boolean;
  pipelineRunId?: string;
  nodeId?: string;
  refreshTerminalDispositions?: string[];
}

/**
 * Thrown by source adapters when required credentials are not configured.
 * Callers should map this to a 200-OK skipped response so a single missing
 * key does not fail the whole pipeline DAG.
 */
export class MissingCredentialsError extends Error {
  readonly missing: string[];
  constructor(missing: string | string[]) {
    const arr = Array.isArray(missing) ? missing : [missing];
    super(`Missing credentials: ${arr.join(', ')}`);
    this.name = 'MissingCredentialsError';
    this.missing = arr;
  }
}

/**
 * Thrown when a credential EXISTS but the upstream API rejects it (401/403).
 *
 * Same class of event as a missing key, not an API outage — and it must be
 * raised from OUTSIDE `withCircuitBreaker`. Throwing on a 401 inside the breaker
 * makes `recordFailure` run before the error can propagate, so the handler's
 * skipped branch can never take it back: `source-foursquare` did exactly that
 * and accumulated 350 breaker failures with `success_count = 0` while every run
 * still reported HTTP 200 success. A rejected key is a configuration problem for
 * an operator to fix; the API itself answered fine.
 */
export class InvalidCredentialsError extends Error {
  readonly missing: string[];
  readonly status: number;
  constructor(keyName: string | string[], status: number) {
    const arr = Array.isArray(keyName) ? keyName : [keyName];
    super(`Invalid credentials (HTTP ${status}): ${arr.join(', ')}`);
    this.name = 'InvalidCredentialsError';
    this.missing = arr;
    this.status = status;
  }
}

/**
 * Build a 200-OK response body that signals a source was skipped because
 * credentials were missing. Pipeline-executor treats this as a non-fatal
 * skipped node, not a failure.
 */
export function skippedResponse(reason: string, missing: string[]): Record<string, unknown> {
  return {
    success: true,
    skipped: true,
    reason,
    missing_credentials: missing,
    items: 0,
    items_total: 0,
    items_processed: 0,
    items_succeeded: 0,
    items_failed: 0,
  };
}

export interface RawItem {
  sourceId: string;
  data: Record<string, unknown>;
}

export interface NormalizedItem {
  entityType: string;
  sourceId: string;
  sourceName: string;
  name: string;
  description?: string;
  location?: {
    lat?: number;
    lng?: number;
    address?: string;
    city?: string;
    country?: string;
    countryCode?: string;
    country_code?: string;
    /**
     * Postal code, administrative region and IANA timezone.
     *
     * Added 2026-10-04. Until then this block stopped at `countryCode`, so a
     * source that KNEW the postcode had nowhere on the contract to put it — the
     * third instance of the gap the two fields below already record, and the
     * same resolution.
     *
     * It was not latent. ~13 adapters had the data and smuggled it through an
     * `as NormalizedItem` cast (`source-gaybasel`, `source-osm-venue` under the
     * `postcode` spelling, `source-qcal`, `source-queer-kalender`,
     * `source-milchjugend`, `source-haz-ch`, `source-eventfrog`, …), which type-
     * checks and reads as deliberate. Every adapter without that cast simply
     * dropped the value. Meanwhile both commit RPCs have read
     * `location.postal_code` / `location.state` / `location.timezone` since
     * `20260807100100` — the readers were waiting on a contract that could not
     * express the fields.
     *
     * `state` carries the alias set `pipeline-normalize` already canonicalises
     * (`state|region|province|administrative_area`); `postal_code` likewise
     * absorbs `postcode|zip`. Emit the canonical spelling here and let the
     * aliases die at the adapter boundary.
     *
     * `timezone` is IANA (`Europe/Amsterdam`), never a UTC offset — `events`
     * stores IANA and `20260801180253` records that Wikidata's P421 ("UTC+02:00")
     * must never be written to it. Only `events` has the column today; a venue
     * may emit it and commit will ignore it rather than fail.
     */
    postal_code?: string;
    state?: string;
    timezone?: string;
    /**
     * The street address in parts, when the source has them separately
     * (OSM addr:street / addr:housenumber, JSON-LD PostalAddress).
     *
     * Added 2026-12-18 with venues.street / house_number / address_extra
     * (migration 99991797638347). `address` stays the free-text line; these
     * let the venue page print the address in the country's own order.
     * Emit them only when the source delivers them as separate fields — never
     * split a free-text line here. Committed to a venue only when the venue's
     * stored address is this same text (trg_staging_venue_address_parts).
     */
    street?: string;
    house_number?: string;
    /** Floor, unit, suite (OSM addr:unit / addr:floor). */
    address_extra?: string;
  };
  dates?: {
    start?: string | null;
    end?: string | null;
  };
  tags?: string[];
  urls?: string[];
  images?: string[];
  /**
   * Controlled accessibility slugs from `public.amenities` WHERE kind='accessibility'.
   *
   * Added 2026-08-30. Until then this interface had no accessibility field at
   * all, so a source could not EXPRESS "wheelchair accessible" — which is why
   * `venues.accessibility_attributes` sat populated on 6 of 26,867 venues while
   * `_shared/venue-consensus.ts` had been reading this exact path for months.
   * The gap was in the contract, not in the data.
   *
   * NEGATIVE ASSERTIONS ARE FIRST-CLASS. `not-wheelchair-accessible`,
   * `not-step-free` and `no-accessible-restroom` are real values and must never
   * be collapsed into absence — "we checked and it is not accessible" is more
   * useful to a disabled traveller than silence. A source that knows a door is
   * inaccessible is REQUIRED to say so here rather than omit the field.
   *
   * Contradicting pairs are resolved downstream (accessibility-vocab.ts) and
   * gate to human review; an adapter may emit both halves if its upstream really
   * says both. Do not resolve them in the adapter — that hides the disagreement.
   */
  accessibility_attributes?: string[];
  /**
   * The venue an event happens at, as free text.
   *
   * Added 2027-05-02. Until then this interface had no venue_name either, so the
   * event adapters that knew one had nowhere to put it and stashed it in
   * `metadata.venue_name` — while `commit_event_staging_item` read the TOP level.
   * The two never met: Ticketmaster had 417 live events missing a venue name and
   * all 417 carried one in metadata. Same shape as the accessibility gap above,
   * one column later.
   *
   * This matters out of proportion to its size. Only 5.4% of live events carry a
   * resolved `venue_id`, so venue_name is the identity signal the event dedup arms
   * actually run on (`despace_same_venue_name_exact_ts`, auto at 0.96, and the
   * cross-source arm). Where it is null those arms are blind.
   *
   * Emit it here, at the top level. The commit function still falls back to
   * `metadata.venue_name` for adapters that have not moved, so both work — but a
   * fallback is not the contract.
   */
  venue_name?: string;
  contacts?: {
    email?: string;
    phone?: string;
    website?: string;
  };
  metadata: Record<string, unknown>;
}

export interface SourceAdapter {
  name: string;
  entityType: string;
  fetch(config: AdapterConfig): Promise<RawItem[]>;
  normalize(raw: RawItem): NormalizedItem;
  getSourceId(raw: RawItem): string;
}

/**
 * Deterministic stringify with recursively sorted keys, so two normalized
 * payloads compare equal regardless of key ordering (Postgres jsonb reorders
 * keys on round-trip). Used only for refresh change-detection.
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/** Stamp marketplace_feed_presence for a batch. Never throws. */
export async function markMarketplacePresent(
  supabase: SupabaseClient,
  sourceName: string,
  ids: string[],
): Promise<number> {
  let stamped = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000).filter((id) => typeof id === 'string' && id !== '');
    if (chunk.length === 0) continue;
    try {
      const { data, error } = await supabase.rpc('marketplace_mark_present', {
        p_source_name: sourceName,
        p_ids: chunk,
      });
      if (error) {
        console.warn(
          `[source-adapter] marketplace_mark_present failed for ${sourceName}: ${error.message}`,
        );
        return stamped;
      }
      stamped += typeof data === 'number' ? data : 0;
    } catch (e) {
      console.warn(
        `[source-adapter] marketplace_mark_present threw for ${sourceName}: ${(e as Error).message}`,
      );
      return stamped;
    }
  }
  return stamped;
}

/**
 * Source ids of news items already rejected with the same title and text
 * (public.news_settled_rejections). Fails open: an unreadable answer skips nothing.
 */
export async function settledNewsRejections(
  supabase: SupabaseClient,
  sourceName: string,
  rows: {
    source_entity_id: string;
    raw_data: Record<string, unknown>;
    normalized_data?: unknown;
    source_type?: string;
  }[],
): Promise<Set<string>> {
  const podcasts = rows.filter((row) => isRssPodcastCapture(sourceName, row));
  const settled = await settledRssPodcastCaptures(podcasts, (items) =>
    supabase.rpc('rss_podcast_settled_captures', { p_items: items }),
  );
  const legacy = rows.filter((row) => !isRssPodcastCapture(sourceName, row));
  if (!legacy.length) return settled;
  try {
    const { data, error } = await supabase.rpc('news_settled_rejections', {
      p_source_name: sourceName,
      p_items: legacy.map((r) => ({
        id: r.source_entity_id,
        title: r.raw_data.title ?? null,
        content: r.raw_data.content ?? null,
        excerpt: r.raw_data.excerpt ?? null,
      })),
    });
    if (error) throw new Error(error.message);
    for (const result of (data ?? []) as { source_entity_id: string }[])
      settled.add(result.source_entity_id);
    return settled;
  } catch (e) {
    console.warn(
      `[source-adapter] news_settled_rejections failed for ${sourceName}: ${(e as Error).message}`,
    );
    return settled;
  }
}

/**
 * Write fetched items to ingestion_staging in batch.
 * Returns the number of rows inserted (or, in refresh mode, inserted + re-opened).
 *
 * `config.entityType` overrides `adapter.entityType` for this batch — used
 * by source-csv-upload to write per-row classified groups to staging
 * without spawning a separate adapter per group. (Issue #113)
 *
 * `config.sourceType` overrides the staged row's `source_type` tag while
 * `source_name` stays `adapter.name` — used by the admin-triggered import-*
 * fetchers so provenance shows the import path ('import-foursquare') without
 * breaking source_name-keyed continuity (venue_sources junction rows,
 * source_reliability weights).
 *
 * `config.refresh` (opt-in; used by the recurring marketplace sources) changes
 * the idempotency behavior from INSERT-skip to UPSERT-on-change: an already-seen
 * product whose normalized payload CHANGED has its staging row refreshed, and if
 * it was already committed it is re-opened to disposition='pending' — preserving
 * ai_validation_status/classification_result so validate/relevance SKIP it and
 * only the commit RPC re-runs (updating price/stock + writing price_history).
 * Unchanged products are still skipped. Non-refresh callers (news/venue/event
 * pipelines) are completely unaffected.
 */
export async function writeToStaging(
  supabase: SupabaseClient,
  adapter: SourceAdapter,
  rawItems: RawItem[],
  config: AdapterConfig & {
    targetTable: string;
    entityType?: string;
    refresh?: boolean;
    sourceType?: string;
    onSettledSkipped?: (n: number) => void;
  },
): Promise<number> {
  if (rawItems.length === 0) return 0;

  const entityType = config.entityType || adapter.entityType;

  // Deduplicate within the batch by sourceId to prevent duplicate staging rows
  const seen = new Set<string>();
  let rows = rawItems.flatMap((raw) => {
    const sid = adapter.getSourceId(raw);
    if (seen.has(sid)) return [];
    seen.add(sid);
    const normalized = adapter.normalize(raw);
    if (entityType === 'event') {
      const contract = validateEventSourceContract(normalized);
      normalized.metadata = {
        ...normalized.metadata,
        source_contract: {
          version: 1,
          errors: contract.errors,
          warnings: contract.warnings,
        },
      };
    }
    return [
      {
        source_type: config.sourceType || adapter.name,
        source_name: adapter.name,
        source_entity_id: sid,
        entity_type: entityType,
        target_table: config.targetTable,
        raw_data: raw.data,
        normalized_data: normalized,
        pipeline_run_id: config.pipelineRunId || null,
        node_id: config.nodeId || null,
        job_id: config.pipelineRunId || '00000000-0000-0000-0000-000000000000',
      },
    ];
  });

  if (rows.length === 0) return 0;
  if (config.targetTable === 'news_articles') {
    const settled = await settledNewsRejections(supabase, adapter.name, rows);
    rows = rows.filter((r) => !settled.has(r.source_entity_id));
    config.onSettledSkipped?.(settled.size);
    if (rows.length === 0) return 0;
  }
  if (entityType === 'event') {
    flagSeriesAnomalies(
      adapter.name,
      rows.map((r) => r.normalized_data as NormalizedItem),
    );
  }

  // Copy the batch's images into R2 now — some sources' links expire in days.
  warmImagesInBackground(rows.flatMap((r) => (r.normalized_data as NormalizedItem).images ?? []));

  const isDuplicate = (e: { code?: string; message?: string }) =>
    e.code === '23505' || !!e.message?.includes('duplicate key');

  // Refresh mode (opt-in): per-row upsert-on-change so recurring re-syncs update
  // prices/stock on existing listings, not just add new products.
  if (config.refresh) {
    // Presence is recorded for EVERY fetched product, changed or not. The loop
    // below skips unchanged products, so without this a stable product and a
    // delisted one look identical downstream (last_seen_at only moves on change).
    // run_marketplace_absent_sweep reads this. Best effort: a failed stamp must
    // never fail the sync, it only delays retirement.
    if (config.targetTable === 'marketplace_listings') {
      await markMarketplacePresent(
        supabase,
        adapter.name,
        rows.map((r) => r.source_entity_id),
      );
    }
    let touched = 0;
    for (const row of rows) {
      const { data: existing } = await supabase
        .from('ingestion_staging')
        .select('id, normalized_data, disposition')
        .eq('source_name', row.source_name)
        .eq('source_entity_id', row.source_entity_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!existing) {
        const { error } = await supabase.from('ingestion_staging').insert(row);
        if (!error) touched++;
        else if (!isDuplicate(error))
          throw new Error(`Staging write failed for ${adapter.name}: ${error.message}`);
        continue;
      }

      const changed =
        stableStringify(existing.normalized_data) !== stableStringify(row.normalized_data);
      if (!changed) continue;

      const update: Record<string, unknown> = {
        raw_data: row.raw_data,
        normalized_data: row.normalized_data,
        updated_at: new Date().toISOString(),
      };
      // Re-open committed rows so the commit RPC reprocesses the changed payload.
      // Preserve ai_validation_status / classification_result (not touched here)
      // so the LLM relevance gate is NOT re-run for price/stock deltas.
      const refreshable = config.refreshTerminalDispositions ?? ['committed'];
      if (refreshable.includes(existing.disposition)) {
        update.disposition = 'pending';
        update.processed_at = null;
        update.error_message = null;
      }
      const { error } = await supabase
        .from('ingestion_staging')
        .update(update)
        .eq('id', existing.id);
      if (error) throw new Error(`Staging refresh failed for ${adapter.name}: ${error.message}`);
      touched++;
    }
    return touched;
  }

  // Review location lookup runs per row. Keep location-bearing writes under the
  // REST statement budget, and shrink the current chunk on a confirmed rollback.
  const fillsLocation = ['events', 'venues', 'organizations', 'hotels', 'stays'].includes(
    config.targetTable,
  );
  let batchSize = fillsLocation ? Math.min(75, rows.length) : rows.length;
  let inserted = 0;
  let offset = 0;
  while (offset < rows.length) {
    const chunk = rows.slice(offset, offset + batchSize);
    const { error } = await supabase.from('ingestion_staging').insert(chunk);
    if (!error) {
      inserted += chunk.length;
    } else if (fillsLocation && error.code === '57014' && chunk.length > 1) {
      batchSize = Math.floor(chunk.length / 2);
      continue;
    } else if (isDuplicate(error)) {
      // Uniqueness conflicts roll back the bulk insert. Keep new rows and skip
      // known duplicates by retrying only this chunk.
      for (const row of chunk) {
        const { error: rowErr } = await supabase.from('ingestion_staging').insert(row);
        if (!rowErr) inserted++;
        else if (!isDuplicate(rowErr)) {
          throw new Error(`Staging write failed for ${adapter.name}: ${rowErr.message}`);
        }
      }
    } else {
      throw new Error(`Staging write failed for ${adapter.name}: ${error.message}`);
    }
    offset += chunk.length;
  }
  return inserted;
}
