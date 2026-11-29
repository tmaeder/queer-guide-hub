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
} from '../_shared/supabase-client.ts'
import { anthropicMessages } from '../_shared/anthropic-shim.ts'
import { hasValidWebhookSecret } from '../_shared/webhook-auth.ts'
import { applySuggestion, insertSuggestion } from '../_shared/ai-suggestions.ts'
import { decodeHtmlEntities } from '../_shared/news-quality/sanitize.ts'
import { isSenseCategory } from '../_shared/tag-style.ts'
import { TRANSLATION_LOCALES } from '../_shared/locales.ts'

interface BatchInput {
  table: string
  locale: string
  field?: 'name' | 'title' | 'description'
  batch_limit?: number
  dry_run?: boolean
  /** Only translate unified_tags whose quality_score >= this (avoids spending
   *  LLM budget on stub/low-value glossary entries). Ignored for other tables. */
  min_quality?: number
}

const TABLE_FIELDS: Record<
  string,
  { id_field: string; sources: Array<'name' | 'title' | 'description'>; i18n_map: Record<string, string> }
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
}

// Derived from _shared/locales.ts, never retyped. The hardcoded set that used
// to live here was the pipeline's FIRST locale list and had drifted:
// `de fr es it pt nl pl ru tr uk sv` against a dispatcher seeding
// `de fr es it pt ru zh ja ko ar`. Measured on prod 2026-09-19, that rejected
// 60 of 150 targets on every fire — zh/ja/ko/ar could never be translated —
// while the cron reported success 5,562/5,562 because nothing read the
// response. Drift-tested by _shared/locales.test.ts.
const ALLOWED_LOCALES = new Set(TRANSLATION_LOCALES)

const SYSTEM_PROMPT = `You translate UI strings for queer.guide, an LGBTQ+ travel and community platform. Source language is English. Translations must:

- Preserve queer-specific terminology (Bear, Twink, Drag, Two-Spirit, BDSM, kink-friendly, etc.) using the target locale's queer-community-accepted forms.
- Keep proper nouns (city names, festival names, venue names) untranslated unless a different name is the canonical local form.
- Match the source register: tag names are short, headlines are punchy, descriptions are neutral-informative.
- Output ONLY the JSON object specified. No commentary.

Output format:
{ "<source_string>": "<translated_string>", ... }

If a source string can't be translated meaningfully (e.g. it is already in the target locale, or is a proper noun that should not change), return the source unchanged.`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  try {
    const supabase = getServiceClient()

    // Auth, in order: internal-secret (pg_cron via Vault internal_invoke_secret),
    // then the dedicated webhook secret (if configured), then admin user.
    const webhookOk = hasValidWebhookSecret(req, 'TRANSLATE_I18N_WEBHOOK_SECRET', 'WEBHOOK_SECRET')
    if (!hasInternalSecret(req) && !webhookOk) {
      const auth = await requireAdmin(req, supabase)
      if (auth instanceof Response) return auth
    }

    const body: BatchInput = await req.json().catch(() => ({} as BatchInput))
    if (!body.table || !TABLE_FIELDS[body.table]) {
      return errorResponse(
        `table required: ${Object.keys(TABLE_FIELDS).join(', ')}`,
        400,
        req,
      )
    }
    if (!body.locale || !ALLOWED_LOCALES.has(body.locale)) {
      return errorResponse(
        `locale must be one of: ${[...ALLOWED_LOCALES].join(', ')}`,
        400,
        req,
      )
    }
    const cfg = TABLE_FIELDS[body.table]
    const field: 'name' | 'title' | 'description' =
      (body.field as 'name' | 'title' | 'description') ?? cfg.sources[0]
    if (!cfg.sources.includes(field)) {
      return errorResponse(
        `field must be one of ${cfg.sources.join(', ')} for table ${body.table}`,
        400,
        req,
      )
    }
    const i18nCol = cfg.i18n_map[field]
    const batchLimit = Math.min(body.batch_limit ?? 25, 50)
    const dryRun = body.dry_run === true

    // Optional quality gate (unified_tags only): translate good content first.
    const qualityGated = body.table === 'unified_tags' && typeof body.min_quality === 'number'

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
    const senseGated = body.table === 'unified_tags' && field === 'name'

    // A city or country description carries the destination's legal and
    // safety picture. In a criminalizing or death-penalty country an
    // unreviewed machine translation is not published: it is stored as a
    // pending suggestion and the reader keeps the reviewed English.
    const riskGated =
      field === 'description' && (body.table === 'cities' || body.table === 'countries')
    const selectCols = [
      cfg.id_field,
      field,
      i18nCol,
      qualityGated ? 'quality_score' : null,
      senseGated ? 'category' : null,
      riskGated && body.table === 'cities' ? 'country_id' : null,
    ]
      .filter(Boolean)
      .join(', ')

    // Fetch rows missing this locale, filtered in the DATABASE. Filtering only
    // in JS after `limit(batch * 4)` starved sparse fields: the oldest rows
    // with no source text, or already translated, filled the overscan on every
    // run and the same window was re-read forever. The JS filter below stays
    // as a second check.
    let query = supabase
      .from(body.table)
      .select(selectCols)
      .not(field, 'is', null)
      .is(`${i18nCol}->>${body.locale}`, null)
    // Translate only pages a reader can reach: deindexed city shells, closed
    // or deindexed venues and past events (99% of the events table) are skipped.
    if (body.table === 'cities') query = query.eq('seo_indexable', true)
    if (body.table === 'venues') query = query.eq('seo_indexable', true).is('closed_at', null)
    if (body.table === 'events') query = query.gte('start_date', new Date().toISOString())
    query = qualityGated
      ? query.order('quality_score', { ascending: false, nullsFirst: false })
      : query.order('updated_at', { ascending: true, nullsFirst: false })
    const { data: rows, error: fetchErr } = await query.limit(batchLimit * 4) // overscan; filter in JS
    if (fetchErr) return errorResponse(fetchErr.message, 500, req)

    type Row = Record<string, unknown>
    // The select list is built at runtime, so supabase-js cannot infer a row type.
    const candidates = ((rows ?? []) as unknown as Row[]).filter((r: Row) => {
      const source = r[field]
      if (!source || typeof source !== 'string' || source.trim() === '') return false
      if (qualityGated && Number(r['quality_score'] ?? 0) < (body.min_quality as number)) return false
      if (senseGated && isSenseCategory(r['category'] as string | null)) return false
      const i18n = (r[i18nCol] as Record<string, unknown> | null) ?? {}
      return !i18n[body.locale]
    })

    // Skip items that already have a non-terminal translation suggestion for
    // this (locale, field). Avoids burning LLM tokens on items the reviewer
    // hasn't touched yet (also enforced at DB level by the partial unique
    // index from migration 20260429270000).
    let pending: Row[] = candidates
    if (candidates.length > 0) {
      const ids = candidates.map((r: Row) => r[cfg.id_field] as string)
      const { data: existing } = await supabase
        .from('ai_suggestions')
        .select('entity_id, status, current_value')
        .eq('suggestion_type', 'translation')
        .eq('entity_type', body.table)
        .eq('locale', body.locale)
        .eq('proposed_value->>field', field)
        .in('entity_id', ids)
        .in('status', ['pending', 'approved', 'rejected'])
      // A reviewer's rejection holds for the source text it was made against:
      // the same English is not re-translated and re-queued forever, but an
      // edited source gets a fresh translation.
      const sourceOf = new Map(candidates.map((r: Row) => [r[cfg.id_field] as string, String(r[field])]))
      const skipIds = new Set(
        (existing ?? [])
          .filter((e) =>
            e.status !== 'rejected' ||
            (e.current_value as { value?: string } | null)?.value ===
              decodeHtmlEntities(sourceOf.get(e.entity_id as string) ?? ''),
          )
          .map((e) => e.entity_id),
      )
      pending = candidates.filter((r: Row) => !skipIds.has(r[cfg.id_field] as string)).slice(0, batchLimit)
    }

    if (pending.length === 0) {
      return jsonResponse(
        { success: true, table: body.table, locale: body.locale, field, translated: 0, skipped: 0, errors: [], dry_run: dryRun },
        200,
        req,
      )
    }

    // Build the JSON-array prompt. Decode HTML entities in the source first so the
    // LLM never sees (and never echoes) raw `&#038;`/`&#8217;` into translations.
    const sources = pending.map((r: Row) => decodeHtmlEntities(String(r[field])))
    const noun = field === 'description' ? 'descriptions' : field === 'title' ? 'titles' : 'names'
    const userMsg = `Locale target: ${body.locale}\n\nTranslate each of the following ${noun} (deduplicated):\n\n${JSON.stringify(sources)}`

    let translated: Record<string, string> = {}
    let llmError: string | null = null
    if (!dryRun) {
      try {
        const resp = await anthropicMessages({
          callerFn: 'translate-i18n-batch',
          model: 'claude-sonnet-4-6',
          max_tokens: 4000,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userMsg }],
          temperature: 0.2,
          timeoutMs: 30000,
        })
        const text = resp.content?.[0]?.text ?? ''
        const json = extractJson(text)
        if (json && typeof json === 'object') {
          translated = json as Record<string, string>
        } else {
          llmError = 'LLM returned non-JSON output'
        }
      } catch (e) {
        llmError = e instanceof Error ? e.message : 'LLM error'
      }
    }

    if (llmError) {
      return errorResponse(`translate failed: ${llmError}`, 502, req)
    }

    // Resolve the risk gate per row: location_is_high_risk is the one
    // definition of "criminalizing or death penalty" (same as safety_gated).
    const heldForReview = new Set<string>()
    if (riskGated && !dryRun) {
      for (const row of pending as Row[]) {
        const id = row[cfg.id_field] as string
        const { data: risky, error: riskErr } = await supabase.rpc('location_is_high_risk', {
          p_country_id: body.table === 'countries' ? id : (row['country_id'] as string | null),
          p_city_id: body.table === 'cities' ? id : null,
        })
        // Fail closed: an unknown risk is treated as high risk.
        if (riskErr || risky !== false) heldForReview.add(id)
      }
    }

    let written = 0
    let held = 0
    const errors: Array<{ id: string; error: string }> = []
    const sourceRunId = crypto.randomUUID()
    for (const row of pending as Row[]) {
      const id = row[cfg.id_field] as string
      // Match the decoded key used when building the prompt.
      const source = decodeHtmlEntities(String(row[field]))
      const t = translated[source]
      if (!t) {
        errors.push({ id, error: 'no translation in LLM response' })
        continue
      }
      if (dryRun) {
        written++
        continue
      }

      // Route through ai_suggestions (PR 7 cutover). High-confidence rows
      // auto-apply via the shared applySuggestion helper, which performs the
      // JSONB merge into <table>.<field>_i18n. The merge preserves locales
      // we didn't touch — only the target locale's slot is set.
      let inserted
      try {
        inserted = await insertSuggestion(supabase, {
          suggestion_type: 'translation',
          entity_type: body.table,
          entity_id: id,
          locale: body.locale,
          proposed_value: { field, value: t },
          current_value: { value: source },
          source: 'anthropic',
          source_model: 'claude-sonnet-4-6',
          source_run_id: sourceRunId,
          confidence: 0.9,
          ...(heldForReview.has(id)
            ? { status: 'pending', review_notes: 'high-risk destination: human review before publishing' }
            : { status: 'approved', approved_at: new Date().toISOString() }),
        })
      } catch (e) {
        // 23505 from the partial unique index = a concurrent run already
        // inserted a non-terminal row for this tuple. Skip silently.
        const msg = e instanceof Error ? e.message : 'unknown insert error'
        if (msg.includes('ai_suggestions_translation_idempotency_idx')) continue
        errors.push({ id, error: msg })
        continue
      }

      if (heldForReview.has(id)) {
        held++
        continue
      }

      try {
        const ok = await applySuggestion(supabase, { ...inserted, locale: inserted.locale ?? null })
        if (ok) {
          await supabase
            .from('ai_suggestions')
            .update({ status: 'applied', applied_at: new Date().toISOString() })
            .eq('id', inserted.id)
          written++
        } else {
          errors.push({ id, error: 'translation apply unsupported' })
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'unknown apply error'
        await supabase
          .from('ai_suggestions')
          .update({ review_notes: `auto-apply failed: ${msg}` })
          .eq('id', inserted.id)
        errors.push({ id, error: msg })
      }
    }

    return jsonResponse(
      {
        success: true,
        table: body.table,
        locale: body.locale,
        field,
        translated: written,
        held_for_review: held,
        skipped: pending.length - written - held,
        errors,
        dry_run: dryRun,
        sample: dryRun ? pending.slice(0, 3).map((r: Row) => ({
          id: r[cfg.id_field],
          source: r[field],
          translation: translated[String(r[field])] ?? null,
        })) : undefined,
      },
      200,
      req,
    )
  } catch (err) {
    console.error('translate-i18n-batch:', err)
    return errorResponse((err as Error).message, 500, req)
  }
})

/**
 * Extract a JSON object from LLM text. Tolerates surrounding prose / code
 * fences. Returns null if nothing parsable.
 */
function extractJson(text: string): unknown | null {
  if (!text) return null
  // Try direct parse first.
  try {
    return JSON.parse(text)
  } catch {
    // fall through
  }
  // Find first '{' and matching '}' via brace counting.
  const start = text.indexOf('{')
  if (start < 0) return null
  let depth = 0
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) {
        const slice = text.slice(start, i + 1)
        try {
          return JSON.parse(slice)
        } catch {
          return null
        }
      }
    }
  }
  return null
}
