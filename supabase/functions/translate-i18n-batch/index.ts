/**
 * translate-i18n-batch — Wave E of the Search Intelligence rollup.
 *
 * Batch-translates `name` / `title` / `description` columns into the
 * `*_i18n` JSONB columns introduced by #155 (unified_tags) and #172
 * (per-entity polish). Uses Anthropic Claude via the project's existing
 * anthropic-shim helper so prompts can carry LGBTQ+ domain context that
 * generic translators lose.
 *
 * Body:
 *   {
 *     table:        'unified_tags' | 'venues' | 'events' | 'news_articles'
 *                   | 'marketplace_listings' | 'personalities'
 *                   | 'queer_villages' | 'cities' | 'countries' | 'hotels',
 *     locale:       'de' | 'fr' | 'es' | ...,    // BCP-47
 *     field:        'name' | 'title' | 'description',
 *     batch_limit:  default 25,
 *     dry_run:      boolean (no DB writes)
 *   }
 *
 * Auth: admin OR webhook-secret (so a future cron can drive it).
 *
 * Output: { translated, skipped, errors[], dry_run, sample? }
 */

import {
  getServiceClient,
  jsonResponse,
  errorResponse,
  corsResponse,
  requireAdmin,
  hasInternalSecret,
} from '../_shared/supabase-client.ts';
import { anthropicMessages } from '../_shared/anthropic-shim.ts';
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts';
import { insertSuggestion } from '../_shared/ai-suggestions.ts';
import { decodeHtmlEntities } from '../_shared/news-quality/sanitize.ts';
import { isSenseCategory } from '../_shared/tag-style.ts';
import { TRANSLATION_LOCALES } from '../_shared/locales.ts';
import { buildUserMessage, translateIsolating } from './batch.ts';

/** How long a string the model could not translate on its own is skipped. */
const UNTRANSLATABLE_RETRY_DAYS = 30;
/** Splitting a failed batch stops here; what is left waits for the next run. */
const SPLIT_BUDGET_MS = 90_000;

interface BatchInput {
  table: string;
  locale: string;
  field?: 'name' | 'title' | 'description';
  batch_limit?: number;
  dry_run?: boolean;
  /** Only translate unified_tags whose quality_score >= this (avoids spending
   *  LLM budget on stub/low-value glossary entries). Ignored for other tables. */
  min_quality?: number;
}

const TABLE_FIELDS: Record<
  string,
  {
    id_field: string;
    sources: Array<'name' | 'title' | 'description'>;
    i18n_map: Record<string, string>;
  }
> = {
  unified_tags: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  venues: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  personalities: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  queer_villages: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  cities: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  countries: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  hotels: {
    id_field: 'id',
    sources: ['name', 'description'],
    i18n_map: { name: 'name_i18n', description: 'description_i18n' },
  },
  events: {
    id_field: 'id',
    sources: ['title', 'description'],
    i18n_map: { title: 'title_i18n', description: 'description_i18n' },
  },
  tour_departures: {
    id_field: 'id',
    sources: ['title', 'description'],
    i18n_map: { title: 'title_i18n', description: 'description_i18n' },
  },
  news_articles: {
    id_field: 'id',
    sources: ['title'],
    i18n_map: { title: 'title_i18n' },
  },
  marketplace_listings: {
    id_field: 'id',
    sources: ['title', 'description'],
    i18n_map: { title: 'title_i18n', description: 'description_i18n' },
  },
};

// Derived from _shared/locales.ts, never retyped. The hardcoded set that used
// to live here was the pipeline's FIRST locale list and had drifted:
// `de fr es it pt nl pl ru tr uk sv` against a dispatcher seeding
// `de fr es it pt ru zh ja ko ar`. Measured on prod 2026-09-19, that rejected
// 60 of 150 targets on every fire — zh/ja/ko/ar could never be translated —
// while the cron reported success 5,562/5,562 because nothing read the
// response. Drift-tested by _shared/locales.test.ts.
const ALLOWED_LOCALES = new Set(TRANSLATION_LOCALES);

const SYSTEM_PROMPT = `You translate UI strings for queer.guide, an LGBTQ+ travel and community platform. Source language is English. Translations must:

- Preserve queer-specific terminology (Bear, Twink, Drag, Two-Spirit, BDSM, kink-friendly, etc.) using the target locale's queer-community-accepted forms.
- Keep proper nouns (city names, festival names, venue names) untranslated unless a different name is the canonical local form.
- Match the source register: tag names are short, headlines are punchy, descriptions are neutral-informative.
- Output ONLY the JSON object specified. No commentary.

The input is a JSON object mapping numbers to English strings. Output format:
{ "1": "<translation of string 1>", "2": "<translation of string 2>", ... }
Use exactly the numbers from the input.

If a source string can't be translated meaningfully (e.g. it is already in the target locale, or is a proper noun that should not change), return the source unchanged.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req);
  try {
    const supabase = getServiceClient();

    // Auth, in order: internal-secret (pg_cron via Vault internal_invoke_secret),
    // then the dedicated webhook secret (if configured), then admin user.
    const webhookOk = hasValidWebhookSecret(req, 'TRANSLATE_I18N_WEBHOOK_SECRET', 'WEBHOOK_SECRET');
    if (!hasInternalSecret(req) && !webhookOk) {
      const auth = await requireAdmin(req, supabase);
      if (auth instanceof Response) return auth;
    }

    const body: BatchInput = await req.json().catch(() => ({}) as BatchInput);
    if (!body.table || !TABLE_FIELDS[body.table]) {
      return errorResponse(`table required: ${Object.keys(TABLE_FIELDS).join(', ')}`, 400, req);
    }
    if (!body.locale || !ALLOWED_LOCALES.has(body.locale)) {
      return errorResponse(`locale must be one of: ${[...ALLOWED_LOCALES].join(', ')}`, 400, req);
    }
    const cfg = TABLE_FIELDS[body.table];
    const field: 'name' | 'title' | 'description' =
      (body.field as 'name' | 'title' | 'description') ?? cfg.sources[0];
    if (!cfg.sources.includes(field)) {
      return errorResponse(
        `field must be one of ${cfg.sources.join(', ')} for table ${body.table}`,
        400,
        req,
      );
    }
    const i18nCol = cfg.i18n_map[field];
    // Long country narratives regularly exceed the provider's 30-second
    // window in 25-row batches. Keep these batches deliberately small; the
    // job is idempotent and subsequent runs continue from pending coverage.
    const requestedBatchLimit = Math.min(body.batch_limit ?? 25, 50);
    const batchLimit =
      body.table === 'countries' && field === 'description'
        ? Math.min(requestedBatchLimit, 5)
        : requestedBatchLimit;
    const dryRun = body.dry_run === true;

    if (body.table === 'tour_departures' && !dryRun) {
      const { error } = await supabase.rpc('reuse_tour_translations', {
        p_field: field,
        p_locale: body.locale,
      });
      if (error) return errorResponse(error.message, 500, req);
    }

    // Optional quality gate (unified_tags only): translate good content first.
    const qualityGated = body.table === 'unified_tags' && typeof body.min_quality === 'number';

    // NEVER machine-translate the NAME of a sense-category tag. Measured on
    // prod: the translator takes queer slang literally and destroys the term —
    // Stud -> es "Estudio" (a studio), Ussy -> es "Vagina", Trade -> es
    // "Trueque" (barter), Cruising -> fr "Croisière" (a boat cruise), Missing
    // Stair -> es "Escalera que falta". 20261211120200 deleted the 1,735 rows
    // this had already produced; without this gate the next run refills them.
    //
    // Scoped to `name` only. DESCRIPTIONS still translate: prose survives
    // translation, and description_i18n has real readers. It is the bare term
    // that has no reliable target in another language.
    const senseGated = body.table === 'unified_tags' && field === 'name';

    const selectCols = [
      cfg.id_field,
      field,
      i18nCol,
      qualityGated ? 'quality_score' : null,
      senseGated ? 'category' : null,
    ]
      .filter(Boolean)
      .join(', ');

    // Fetch rows missing this locale, filtered in the DATABASE. Filtering only
    // in JS after `limit(batch * 4)` starved sparse fields: the oldest rows
    // with no source text, or already translated, filled the overscan on every
    // run and the same window was re-read forever. The JS filter below stays
    // as a second check.
    //
    // Rows are read in id order after the target's stored cursor
    // (i18n_translation_targets.scan_after). Any fixed order without one keeps
    // every translated row at the front, and each run re-read all of them:
    // 3,180 rows for 80 on marketplace titles, 7.7 s against the 8 s statement
    // timeout (99991798031392). The quality-gated tag order stays as it was.
    const keyset = !qualityGated;
    const overscan = batchLimit * 4;
    let targetId: string | null = null;
    let scanAfter: string | null = null;
    if (keyset) {
      const { data: target, error: targetErr } = await supabase
        .from('i18n_translation_targets')
        .select('id, scan_after')
        .eq('table_name', body.table)
        .eq('field', field)
        .eq('locale', body.locale)
        .maybeSingle();
      if (targetErr)
        console.error('translate-i18n-batch: reading scan cursor failed', targetErr.message);
      targetId = (target?.id as string | undefined) ?? null;
      scanAfter = (target?.scan_after as string | null | undefined) ?? null;
    }
    const fetchRows = (after: string | null) => {
      let query = supabase
        .from(body.table)
        .select(selectCols)
        .not(field, 'is', null)
        .is(`${i18nCol}->>${body.locale}`, null);
      // Translate only pages a reader can reach: deindexed city shells, closed
      // or deindexed venues and past events (99% of the events table) are skipped.
      if (body.table === 'cities') query = query.eq('seo_indexable', true);
      if (body.table === 'venues') query = query.eq('seo_indexable', true).is('closed_at', null);
      if (body.table === 'events') query = query.gte('start_date', new Date().toISOString());
      if (body.table === 'tour_departures') query = query.eq('published', true);
      if (body.table === 'personalities') query = query.eq('visibility', 'public');
      if (body.table === 'unified_tags') query = query.is('merged_into_id', null);
      else if (body.table !== 'tour_departures') query = query.is('duplicate_of_id', null);
      if (after) query = query.gt(cfg.id_field, after);
      query = qualityGated
        ? query.order('quality_score', { ascending: false, nullsFirst: false })
        : query.order(cfg.id_field, { ascending: true });
      return query.limit(overscan); // overscan; filter in JS
    };
    let { data: rows, error: fetchErr } = await fetchRows(scanAfter);
    // Nothing left after the cursor: start over from the beginning now rather
    // than report an empty run (which backs the target off for hours).
    if (!fetchErr && scanAfter && (rows ?? []).length === 0) {
      scanAfter = null;
      ({ data: rows, error: fetchErr } = await fetchRows(null));
    }
    if (fetchErr) return errorResponse(fetchErr.message, 500, req);

    type Row = Record<string, unknown>;
    // The select list is built at runtime, so supabase-js cannot infer a row type.
    const candidates = ((rows ?? []) as unknown as Row[]).filter((r: Row) => {
      const source = r[field];
      if (!source || typeof source !== 'string' || source.trim() === '') return false;
      if (qualityGated && Number(r['quality_score'] ?? 0) < (body.min_quality as number))
        return false;
      if (senseGated && isSenseCategory(r['category'] as string | null)) return false;
      const i18n = (r[i18nCol] as Record<string, unknown> | null) ?? {};
      return !i18n[body.locale];
    });

    // Skip translations already being applied for this locale and field
    // (also enforced at DB level by the partial unique
    // index from migration 20260429270000).
    let pending: Row[] =
      body.table === 'tour_departures'
        ? [...new Map(candidates.map((row) => [String(row[field]), row])).values()]
        : candidates;
    if (pending.length > 0) {
      const ids = candidates.map((r: Row) => r[cfg.id_field] as string);
      const { data: existing } = await supabase
        .from('ai_suggestions')
        .select('entity_id, status, current_value, expires_at')
        .eq('suggestion_type', 'translation')
        .eq('entity_type', body.table)
        .eq('locale', body.locale)
        .eq('proposed_value->>field', field)
        .in('entity_id', ids)
        .in('status', ['pending', 'approved', 'rejected', 'expired']);
      // A reviewer's rejection holds for the source text it was made against:
      // the same English is not re-translated and re-queued forever, but an
      // edited source gets a fresh translation. An 'expired' row is a string
      // the model could not translate on its own (written below); it holds for
      // the same text until its expires_at, then the string is tried again.
      const sourceOf = new Map(
        candidates.map((r: Row) => [r[cfg.id_field] as string, String(r[field])]),
      );
      const nowIso = new Date().toISOString();
      const skipIds = new Set(
        (existing ?? [])
          .filter((e) => {
            if (e.status === 'pending' || e.status === 'approved') return true;
            const capturedSource = (e.current_value as { value?: string } | null)?.value;
            const currentSource = sourceOf.get(e.entity_id as string) ?? '';
            const sameSource =
              capturedSource === currentSource ||
              capturedSource === decodeHtmlEntities(currentSource);
            if (e.status === 'rejected') return sameSource;
            return sameSource && (e.expires_at === null || (e.expires_at as string) > nowIso);
          })
          .map((e) => e.entity_id),
      );
      pending = pending
        .filter((r: Row) => !skipIds.has(r[cfg.id_field] as string))
        .slice(0, batchLimit);
    }

    // Where the next run starts. A full page continues after the last row this
    // run takes (rows that fit the filters but not the batch come first next
    // time); a short page means the end of the table, so the next run starts
    // over and picks up rows added or skipped since.
    const fetched = (rows ?? []) as unknown as Row[];
    let nextScanAfter: string | null = null;
    if (fetched.length === overscan) {
      const cut =
        pending.length >= batchLimit
          ? Math.max(...pending.map((r) => fetched.indexOf(r)))
          : fetched.length - 1;
      nextScanAfter = String(fetched[cut][cfg.id_field]);
    }
    const saveScanCursor = async () => {
      if (!keyset || !targetId || dryRun) return;
      const { error } = await supabase
        .from('i18n_translation_targets')
        .update({ scan_after: nextScanAfter })
        .eq('id', targetId);
      if (error) console.error('translate-i18n-batch: saving scan cursor failed', error.message);
    };

    if (pending.length === 0) {
      await saveScanCursor();
      return jsonResponse(
        {
          success: true,
          table: body.table,
          locale: body.locale,
          field,
          translated: 0,
          skipped: 0,
          errors: [],
          dry_run: dryRun,
        },
        200,
        req,
      );
    }

    // Decode HTML entities in the source first so the
    // LLM never sees (and never echoes) raw `&#038;`/`&#8217;` into translations.
    const sources = pending.map((r: Row) => decodeHtmlEntities(String(r[field])));
    const noun = field === 'description' ? 'descriptions' : field === 'title' ? 'titles' : 'names';

    // Translation per pending row, by position. A failed batch is split until
    // the string that breaks it stands alone (see batch.ts).
    const translatedAt = new Map<number, string>();
    let untranslatable: number[] = [];
    let deferred: number[] = [];
    let modelCalls = 0;
    if (!dryRun) {
      const res = await translateIsolating(
        sources,
        (subset) => buildUserMessage(body.locale, noun, subset),
        async (userMsg) => {
          const resp = await anthropicMessages({
            callerFn: 'translate-i18n-batch',
            model: 'claude-sonnet-4-6',
            max_tokens: 4000,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: userMsg }],
            temperature: 0.2,
            timeoutMs: 30000,
          });
          return resp.content?.[0]?.text ?? '';
        },
        { deadline: Date.now() + SPLIT_BUDGET_MS },
      );
      modelCalls = res.calls;
      deferred = res.deferred;
      untranslatable = res.untranslatable;
      for (const [i, t] of res.translations) translatedAt.set(i, t);
      // A thrown call says nothing about the strings. Fail as before unless
      // the run already made progress (a translation or an isolated string).
      if (res.error && translatedAt.size === 0 && untranslatable.length === 0) {
        return errorResponse(`translate failed: ${res.error}`, 502, req);
      }
    }

    // Record each string the model could not translate on its own, so the next
    // run moves past it instead of selecting it again. Not a review item: the
    // status is 'expired' and it lapses after UNTRANSLATABLE_RETRY_DAYS.
    let recordedUntranslatable = 0;
    if (untranslatable.length > 0) {
      const expiresAt = new Date(Date.now() + UNTRANSLATABLE_RETRY_DAYS * 86_400_000).toISOString();
      const { error: recErr } = await supabase.from('ai_suggestions').insert(
        untranslatable.map((i) => ({
          suggestion_type: 'translation',
          entity_type: body.table,
          entity_id: pending[i][cfg.id_field] as string,
          locale: body.locale,
          proposed_value: { field, value: null },
          current_value: { value: sources[i] },
          source: 'workers-ai',
          status: 'expired',
          expires_at: expiresAt,
          review_notes:
            'untranslatable: the model returned no parsable answer for this string alone',
        })),
      );
      if (recErr)
        console.error('translate-i18n-batch: recording untranslatable failed', recErr.message);
      else recordedUntranslatable = untranslatable.length;
    }

    let written = 0;
    const errors: Array<{ id: string; error: string }> = [];
    const sourceRunId = crypto.randomUUID();
    for (const [index, row] of (pending as Row[]).entries()) {
      const id = row[cfg.id_field] as string;
      const t = translatedAt.get(index);
      if (!t) {
        // Untranslatable and deferred rows are reported in their own counts.
        if (!dryRun && !untranslatable.includes(index) && !deferred.includes(index)) {
          errors.push({ id, error: 'no translation in LLM response' });
        }
        continue;
      }
      if (dryRun) {
        written++;
        continue;
      }

      // Apply under a target lock against the exact captured English. The
      // maintenance runner retries failures through the same atomic RPC.
      const requiresReview = body.table === 'countries' && field === 'description';
      let inserted;
      try {
        inserted = await insertSuggestion(supabase, {
          suggestion_type: 'translation',
          entity_type: body.table,
          entity_id: id,
          locale: body.locale,
          proposed_value: { field, value: decodeHtmlEntities(t) },
          current_value: { value: String(row[field]) },
          source: 'anthropic',
          source_model: 'claude-sonnet-4-6',
          source_run_id: sourceRunId,
          confidence: 0.9,
          status: requiresReview ? 'pending' : 'approved',
          approved_at: requiresReview ? null : new Date().toISOString(),
        });
      } catch (e) {
        // 23505 from the partial unique index = a concurrent run already
        // inserted a non-terminal row for this tuple. Skip silently.
        const msg = e instanceof Error ? e.message : 'unknown insert error';
        if (msg.includes('ai_suggestions_translation_idempotency_idx')) continue;
        errors.push({ id, error: msg });
        continue;
      }

      if (requiresReview) {
        written++;
        continue;
      }

      try {
        const { data: applied, error: applyError } = await supabase.rpc(
          'auto_apply_ai_translation',
          { p_id: inserted.id },
        );
        if (applyError) throw new Error(applyError.message);
        if (applied?.status === 'applied') written++;
        else if (applied?.status !== 'superseded')
          errors.push({ id, error: applied?.reason ?? 'translation apply deferred' });
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'unknown apply error';
        await supabase
          .from('ai_suggestions')
          .update({ review_notes: `auto-apply failed: ${msg}` })
          .eq('id', inserted.id);
        errors.push({ id, error: msg });
      }
    }

    await saveScanCursor();
    return jsonResponse(
      {
        success: true,
        table: body.table,
        locale: body.locale,
        field,
        translated: written,
        held_for_review: 0,
        untranslatable: recordedUntranslatable,
        deferred: deferred.length,
        model_calls: modelCalls,
        skipped: pending.length - written,
        errors,
        dry_run: dryRun,
        sample: dryRun
          ? pending.slice(0, 3).map((r: Row) => ({
              id: r[cfg.id_field],
              source: r[field],
              translation: null,
            }))
          : undefined,
      },
      200,
      req,
    );
  } catch (err) {
    console.error('translate-i18n-batch:', err);
    return errorResponse((err as Error).message, 500, req);
  }
});
