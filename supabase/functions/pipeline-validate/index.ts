import { gaycitiesStagingBounds, gaycitiesDateReversed, gaycitiesCalendarRuleValue } from './gaycities-time-validation.ts'
import { cameoIdentityHeld, cameoScope } from '../_shared/display-cameo-identity.ts'
import { bearadiseProgrammeHeld } from '../_shared/bearadise-programme-scope.ts'
import { parseIngestionCohort } from '../_shared/ingestion-cohort.ts'
import { getServiceClient, jsonResponse, errorResponse, corsResponse, requireInternalOrAdmin } from '../_shared/supabase-client.ts'
import {
  validateVenueNormalized,
  validateCityNormalized,
  validateCountryNormalized,
} from '../_shared/venue-pipeline-utils.ts'
import {
  validateHotelNormalized, scoreHotelQuality, hotelReviewDisposition,
} from '../_shared/hotel-pipeline-utils.ts'
import { validateMarketplaceNormalized } from '../_shared/marketplace-pipeline-utils.ts'
import { logPipelineError } from '../_shared/pipeline-error-log.ts'
import {
  classifyEntity,
  expectedKindForTargetTable,
  isEntityTypeMismatch,
  type ClassifyInput,
} from '../_shared/entity-classifier.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { isLgbtiConnectionVocab } from '../_shared/lgbti-connection.ts'
import { isJunkTokenTagName } from '../_shared/tag-name-quality.ts'
import { resolveStagingContentType } from '../_shared/content-registry.ts'
import { validatePersonalityContract } from '../_shared/personality-contract.ts'
import { prideScheduleWarnings } from './pride-rules.ts'

// ============================================================
// Pipeline Validate
// Venue-aware rule codes + quality score. Writes to ai_validation_*.
// Rejects hard errors, flags multi-warning items for review.
// ============================================================

Deno.serve(withErrorReporting('pipeline-validate', async (req) => {
  if (req.method === 'OPTIONS') return corsResponse(req)
  const _auth = await requireInternalOrAdmin(req, getServiceClient()); if (_auth instanceof Response) return _auth
  const supabase = getServiceClient()

  try {
    const body = await req.json().catch(() => ({}))
    let cohort: ReturnType<typeof parseIngestionCohort>
    try { cohort = parseIngestionCohort(body) } catch { return errorResponse('invalid_ingestion_cohort', 400, req) }
    const pipelineRunId = body.pipeline_run_id as string | undefined
    const entityType    = body.entityType as string
    const targetTable   = body.targetTable as string | undefined
    const batchSize     = body.batch_size || 50
    const dryRun        = body.dry_run || false
    const warnReview    = body.warn_review_threshold ?? 3  // >N warnings → review

    let query = supabase
      .from('ingestion_staging')
      .select('id, normalized_data, entity_type, target_table, source_name, source_entity_id')
      .eq('ai_validation_status', 'pending')
      // A dispositioned row is FINISHED — committed, rejected, or errored — and
      // re-validating it changes nothing. Without this filter the work list is
      // overwhelmingly dead rows, and because the order is FIFO on created_at
      // they sort AHEAD of the real backlog. Measured for news on 2026-09-11:
      //
      //   rejected  27,928   oldest 2026-05-24
      //   inserted  20,750   oldest 2026-05-24
      //   pending    3,084   oldest 2026-07-14   <- the only actual work
      //   updated/committed/error 440
      //
      // 3,084 of 52,202 rows — 5.9%. At 300/run the drain would spend ~6.8 days
      // re-validating already-published and already-rejected rows before
      // touching the first genuinely-pending one, while reporting 300 processed
      // and items_failed 0 every hour. The July rows had not been touched since
      // 2026-09-04 despite being the oldest pending work.
      //
      // pipeline-deduplicate has carried this same filter all along; validate
      // simply never got it.
      .eq('disposition', 'pending')
      .not('normalized_data', 'is', null)
      .order('created_at', { ascending: true })
      .limit(batchSize)

    if (pipelineRunId) query = query.eq('pipeline_run_id', pipelineRunId)
    if (entityType)    query = query.eq('entity_type', entityType)
    // entity_type is unnormalized AND nullable, so it cannot address a cohort:
    // news staging rows carry 'news_article' (2,658), NULL (1,858) or 'news'
    // (349), and `.eq()` never matches NULL — the 1,858 are unreachable by any
    // entityType value, and the 41 NULL event rows are invisible to the
    // ev-drain-validate cron that exists to drain them. target_table is NOT NULL
    // on every staging row and is what pipeline_hygiene_stats partitions by.
    // The body below already resolves the branch from target_table when
    // entity_type is absent (`item.entity_type || entityType`), and
    // pipeline-commit already takes this same param — only the two selectors
    // were blind.
    if (targetTable)   query = query.eq('target_table', targetTable)

    if (cohort) query = query.in('id', cohort.ids).eq('target_table', cohort.targetTable).in('disposition', ['pending', 'approved'])

    const { data: items, error } = await query
    if (error) return errorResponse(`load: ${error.message}`, 500, req)
    if (!items || items.length === 0) {
      return jsonResponse({ success: true, items: 0, message: 'nothing to validate' }, 200, req)
    }

    let approved = 0, rejected = 0, needsReview = 0, hardFailures = 0

    for (const item of items) {
     try {
      const n = (item.normalized_data ?? {}) as Record<string, unknown>
      const type = item.entity_type || entityType
      // Branch selection via the content registry (entity_type first, then
      // target_table — the same either-matches shape as the old inline
      // `type === X || target_table === Y` conditions). Bodies stay here.
      const validator = resolveStagingContentType(type, item.target_table)?.validator ?? 'generic'

      let errors: string[] = []
      let warnings: string[] = []
      let quality = 100

      if (validator === 'venue') {
        const isHotel = !!n.accommodation_type
        if (isHotel) {
          const r = validateHotelNormalized(n)
          errors = r.errors; warnings = r.warnings
          quality = scoreHotelQuality(n)
        } else {
          const r = validateVenueNormalized(n)
          errors = r.errors; warnings = r.warnings; quality = r.quality
        }
      } else if (validator === 'country') {
        const r = validateCountryNormalized(n)
        errors = r.errors; warnings = r.warnings; quality = r.quality
      } else if (validator === 'marketplace') {
        const r = validateMarketplaceNormalized(n)
        errors = r.errors; warnings = r.warnings; quality = r.quality
      } else if (validator === 'city') {
        const r = validateCityNormalized(n)
        errors = r.errors; warnings = r.warnings; quality = r.quality
      } else if (validator === 'news') {
        // News-specific validation. Tolerant of normalize/adapter shape.
        const minContentLen = (body.min_content_length as number) ?? 120
        const rejectBelow   = (body.reject_below_score as number) ?? 60

        const meta = (n.metadata ?? {}) as Record<string, unknown>
        const urls = (n.urls ?? []) as string[]
        // `||`, NOT `??`, for every multi-source text fallback. `??` only falls
        // through on null/undefined, and pipeline-normalize emits the key as an
        // EMPTY STRING rather than omitting it — so `n.content ?? n.description`
        // returns '' and the body is never read. Measured 2026-08-06: all 34
        // news rows rejected E_NO_CONTENT that hour had content:"" present with
        // the full body sitting in description (106-2340 chars), including real
        // reporting ("Hundreds of thousands attend Pride events in UK").
        const title = String(n.title || n.name || '').trim()
        const url   = String(n.url || urls[0] || meta.url || '').trim()
        const sourceId = (n.source_id as string) || (meta.source_id as string | null) || null
        // Strip HTML for content-length check
        const rawContent = String(n.content || n.description || '')
        let stripped = rawContent
          .replace(/&nbsp;/gi, ' ')
          .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
          .replace(/&amp;/gi, '&')

        stripped = stripped
          .replace(/<|>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
        const dates = (n.dates ?? {}) as Record<string, unknown>
        const publishedAt = (n.published_at as string | undefined)
          ?? (dates.start as string | undefined)
          ?? (meta.published_at as string | undefined)

        // A podcast episode is not an article and its title is not a headline.
        // "Ep 396", "S2E4", "#118" are complete, correct episode titles, and the
        // article-shaped floor rejected 72 of them in a 30-day window, plus 11
        // more on E_TITLE_NOT_INFORMATIVE — which fires on any sub-15-char title
        // with no space, i.e. exactly that shape. The floor drops to 2 for
        // episodes; the placeholder and emoji-only tests still apply, because
        // those catch a BROKEN title rather than a short one.
        const isPodcastItem = String(meta.media_type || n.media_type || '') === 'podcast'
        if (title.length < (isPodcastItem ? 2 : 6)) errors.push('E_TITLE_TOO_SHORT')
        else if (!isPodcastItem && title.length < 15 && !/\s/.test(title)) errors.push('E_TITLE_NOT_INFORMATIVE')
        else if (/^(unnamed|untitled|test|no title|undefined|null)\b/i.test(title)) errors.push('E_TITLE_PLACEHOLDER')
        else if (/^[\p{Emoji}\p{Emoji_Component}\p{So}\s·༻༺𐫱]+$/u.test(title)) errors.push('E_TITLE_EMOJI_ONLY')
        if (title.length > 500) warnings.push('W_TITLE_TRUNCATED')
        if (!sourceId) errors.push('E_MISSING_SOURCE')
        if (!url) errors.push('E_MISSING_URL')
        else {
          try {
            const u = new URL(url)
            if (!['http:', 'https:'].includes(u.protocol)) errors.push('E_INVALID_URL_SCHEME')
          } catch { errors.push('E_INVALID_URL') }
        }
        if (stripped.length < minContentLen) {
          if (stripped.length === 0) errors.push('E_NO_CONTENT')
          else warnings.push('W_CONTENT_THIN')
        }
        // Boilerplate / paywall sniffer
        if (/subscribe|sign in to read|paywall|register to continue/i.test(stripped.slice(0, 400))) {
          warnings.push('W_PAYWALL_SUSPECTED')
        }
        // HTML residue after strip
        if (/&[a-z]+;/i.test(stripped) || /<[a-z]/i.test(stripped)) {
          warnings.push('W_HTML_RESIDUE')
        }
        // Future-dated articles (>1 day ahead) are suspicious
        if (publishedAt) {
          const t = new Date(publishedAt).getTime()
          if (!Number.isFinite(t)) warnings.push('W_INVALID_DATE')
          else if (t > Date.now() + 86400000) warnings.push('W_FUTURE_DATE')
          else if (t < Date.now() - 365 * 86400000 * 5) warnings.push('W_VERY_OLD')
        } else {
          warnings.push('W_NO_PUBLISHED_AT')
        }

        // Replace stripped content back so commit gets clean text
        if (stripped && stripped !== rawContent) {
          (n as Record<string, unknown>).content = stripped
        }

        quality = Math.max(0, 100 - warnings.length * 5 - errors.length * 50)
        if (quality < rejectBelow && errors.length === 0) {
          errors.push('E_QUALITY_BELOW_THRESHOLD')
        }
      } else if (validator === 'personality') {
        const contract = validatePersonalityContract(n)
        errors.push(...contract.errors)
        warnings.push(...contract.warnings)

        const birth = n.birth_date as string | undefined
        if (birth) {
          const year = Number(birth.slice(0, 4))
          if (year < 1000 || year > new Date().getFullYear()) warnings.push('W_BIRTH_YEAR_IMPLAUSIBLE')
        }

        const image = String(n.image_url ?? '').trim()
        if (image && !/^https?:\/\//i.test(image)) errors.push('E_IMAGE_URL_SCHEME')

        const web = String(n.website_url ?? '').trim()
        if (web) {
          try {
            const u = new URL(web)
            if (!['http:', 'https:'].includes(u.protocol)) errors.push('E_WEBSITE_SCHEME')
          } catch { errors.push('E_INVALID_WEBSITE') }
        }

        // Outing guard (audit C-2/H-5): lgbti_connection is a controlled,
        // consent-anchored vocab — never an uncontrolled free-text identity
        // label. A missing value ("no claim") is allowed (warning only); a
        // non-vocab value is a hard error so unconsented scrape labels cannot
        // enter the public corpus.
        const conn = n.lgbti_connection == null ? null : String(n.lgbti_connection).trim()
        if (!conn) warnings.push('W_NO_LGBTI_CONNECTION')
        else if (!isLgbtiConnectionVocab(conn)) errors.push('E_INVALID_LGBTI_CONNECTION')
        quality = Math.max(0, 100 - warnings.length * 5 - errors.length * 40)
      } else if (validator === 'event') {
        // Event-specific validation: title, dates, location, time sanity
        // `||` not `??` on the multi-source fallbacks — see the news branch above.
        const title = String(n.title || n.name || '').trim()
        const loc = (n.location ?? {}) as Record<string, unknown>
        const dates = (n.dates ?? {}) as Record<string, unknown>
        const metadata = (n.metadata ?? {}) as Record<string, unknown>
        const sourceContract = (metadata.source_contract ?? {}) as Record<string, unknown>
        const contractErrors = Array.isArray(sourceContract.errors)
          ? sourceContract.errors.filter((value): value is string => typeof value === 'string')
          : []
        const contractWarnings = Array.isArray(sourceContract.warnings)
          ? sourceContract.warnings.filter((value): value is string => typeof value === 'string')
          : []
        errors.push(...contractErrors)
        warnings.push(...contractWarnings)
        const startStr = String(n.start_date || dates.start || '').trim()
        const endStr   = String(n.end_date || dates.end || '').trim()
        const gaycities = gaycitiesStagingBounds(item.source_name, item.source_entity_id, n)
        if (gaycities === 'invalid') warnings.push('W_GAYCITIES_TIME_CONTRACT_REVIEW')
        const typedBounds = gaycities && gaycities !== 'invalid' ? gaycities : null

        if (title.length < 3) errors.push('E_TITLE_TOO_SHORT')
        if (title.length > 300) warnings.push('W_TITLE_TRUNCATED')
        if (!startStr) errors.push('E_MISSING_START_DATE')

        const startTs = startStr ? new Date(startStr).getTime() : NaN
        const endTs   = endStr   ? new Date(endStr).getTime()   : NaN

        if (startStr && !Number.isFinite(startTs)) errors.push('E_INVALID_START_DATE')
        if (endStr   && !Number.isFinite(endTs))   errors.push('E_INVALID_END_DATE')
        const reversed = typedBounds?.end
          ? gaycitiesDateReversed(typedBounds.start, typedBounds.end)
          : Number.isFinite(startTs) && Number.isFinite(endTs) && endTs < startTs
        if (reversed) {
          errors.push('E_END_BEFORE_START')
        }
        // Past > 1yr → warn (likely already-finished archive data)
        if (Number.isFinite(startTs) && startTs < Date.now() - 365 * 86400_000) {
          warnings.push('W_EVENT_IN_PAST')
        }
        // Future > 5yr → warn (likely parse error)
        if (Number.isFinite(startTs) && startTs > Date.now() + 5 * 365 * 86400_000) {
          warnings.push('W_EVENT_TOO_FAR_FUTURE')
        }

        // Type-specific rules: a pride/protest MARCH starts 10–15:00 on a
        // Saturday. Mirrors automation_rules 'pride_demo_*' — centralized here
        // so pipeline-validate is the single enforcement point.
        //
        // Each rule is evaluated only where the row can answer it: the
        // time-of-day check needs a start that carries a time of day, and the
        // Saturday check is about a single-day march, not a twelve-day festival.
        // See ./pride-rules.ts for the measurement behind that — the checks were
        // firing on 578 rows whose start is a bare date, where they reported the
        // source's date format rather than the event's schedule.
        warnings.push(...prideScheduleWarnings({
          eventType: String(n.event_type ?? ''),
          startStr: typedBounds ? gaycitiesCalendarRuleValue(typedBounds.start) : startStr,
          endStr: typedBounds ? gaycitiesCalendarRuleValue(typedBounds.end) : endStr,
        }))

        // Location: need either venue_id, city, or geo
        const hasVenue = !!n.venue_id
        const city = String(loc.city || n.city || '').trim()
        const lat = Number(loc.lat ?? n.latitude)
        const lng = Number(loc.lng ?? n.longitude)
        const hasGeo = Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0
        if (!hasVenue && !city && !hasGeo) errors.push('E_NO_LOCATION')
        if (hasGeo && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) errors.push('E_GEO_OUT_OF_RANGE')
        if (!hasGeo && !hasVenue) warnings.push('W_NO_GEO')

        // Description length (optional but penalized).
        //
        // The source contract (`_shared/event-source-contract.ts`) already
        // warned about a thin description at <20 chars, and that warning rode
        // in on `metadata.source_contract` and was merged into this same array
        // above. Its condition is a strict SUBSET of this one (<20 implies
        // <30), so a description under 20 characters produced TWO codes for ONE
        // defect and contributed 2 of the `warnReview` warnings needed to park
        // the row in front of a human. The `new Set()` below cannot see it:
        // the codes are different strings, not a repeated one.
        //
        // Measured on prod 2026-10-04 over `ingestion_staging`: 814 event rows
        // carry both codes and ZERO carry the contract code alone, which is the
        // subset relation showing up in the data rather than being argued from
        // the source. 18 of those rows were parked at `pending_review`.
        //
        // The dedup is here and not at the threshold: `warnReview` is correct
        // and is caller-supplied anyway (the gaycities drain scripts pass 6),
        // so lowering it would be both wrong and unreliable. One thin
        // description now costs one warning, whatever the threshold is.
        const desc = String(n.description ?? '').trim()
        const contractFlaggedThinDescription = contractWarnings.includes('W_DESCRIPTION_MISSING_OR_THIN')
        if (desc.length < 30 && !contractFlaggedThinDescription) warnings.push('W_DESCRIPTION_THIN')

        // URLs
        const urls = (n.urls ?? []) as string[]
        for (const u of urls) {
          try {
            const parsed = new URL(u)
            if (!['http:', 'https:'].includes(parsed.protocol)) warnings.push('W_URL_SCHEME')
          } catch { warnings.push('W_INVALID_URL') }
        }

        errors = [...new Set(errors)]
        warnings = [...new Set(warnings)]
        quality = Math.max(0, 100 - warnings.length * 5 - errors.length * 40)
      } else {
        // Minimal generic validation for remaining legacy entities
        const name = String(n.name ?? '').trim()
        if (name.length < 2) errors.push('E_MISSING_NAME')

        // `unified_tags` has no validator of its own, so a glossary term lands
        // in this generic branch and `name.length >= 2` was the ONLY rule it
        // had to pass. The entity-type cross-check below cannot help either —
        // `expectedKindForTargetTable` has no `unified_tags` case, so it
        // short-circuits. Zero warnings means confidence 1.0, which clears the
        // DAG's review gate, which is how `Us`, `No`, `Gb` and `All` were
        // committed as concepts. The shape rule (and why `TV`/`DJ` must pass)
        // is in `_shared/tag-name-quality.ts`, shared with
        // `tag_hygiene_stats().junk_token_name_active` through a parity test.
        //
        // An error means `status='rejected'` + `disposition='rejected'` with
        // the code recorded in `ai_validation_result.errors`, so the decision
        // is legible on the staging row. Note it does NOT reach `review_queue`
        // — only `needs_review` does, despite what the comment below it says.
        if (item.target_table === 'unified_tags' && isJunkTokenTagName(name)) {
          errors.push('E_JUNK_TOKEN_NAME')
        }
        const urls = (n.urls ?? []) as string[]
        for (const u of urls) {
          try { new URL(u) } catch { warnings.push('W_INVALID_URL') }
        }
        quality = Math.max(0, 100 - warnings.length * 5 - errors.length * 50)
      }

      // Per-row entity-type cross-check (issue #113). A CSV upload's
      // target_table is a job-level constant, but each row can be a different
      // kind of thing — we've seen real persons, venues, glossary terms, and
      // postcodes all routed into `personalities`. Classify the normalized
      // row and reject when the classification disagrees with the target.
      // Low-confidence and 'unknown' results fall through (warning instead).
      let classification: ReturnType<typeof classifyEntity> | null = null
      if (expectedKindForTargetTable(item.target_table)) {
        classification = classifyEntity(n as ClassifyInput)
        if (isEntityTypeMismatch(classification, item.target_table)) {
          errors.push('E_ENTITY_TYPE_MISMATCH')
        } else if (classification.classified_as === 'unknown' && classification.confidence === 0) {
          warnings.push('W_ENTITY_TYPE_UNCLEAR')
        }
      }

      let status: 'approved' | 'rejected' | 'needs_review'
      let confidence: number

      // Hotel-aware disposition: quality-driven thresholds override warning-count rule.
      const isHotelItem = validator === 'venue' && !!n.accommodation_type
      if (isHotelItem) {
        const disp = hotelReviewDisposition({ errors, warnings, quality }, quality)
        if (disp === 'auto_reject')  { status = 'rejected';     confidence = 0 }
        else if (disp === 'auto_approve') { status = 'approved'; confidence = Math.max(0.85, quality / 100) }
        else                         { status = 'needs_review'; confidence = 0.5 }
      } else if (errors.length > 0) {
        status = 'rejected'; confidence = 0
      } else if (warnings.length >= warnReview) {
        status = 'needs_review'; confidence = 0.5
      } else {
        status = 'approved'
        confidence = warnings.length === 0 ? 1.0 : Math.max(0.7, 1 - warnings.length * 0.05)
      }

      if (status !== 'rejected' && warnings.includes('W_GAYCITIES_TIME_CONTRACT_REVIEW')) {
        status = 'needs_review'
        confidence = 0.5
      }

      // Prose extraction preserves literal source evidence, but date/subject
      // interpretation still requires editorial review before publication.
      const programmeMeta = (n.metadata ?? {}) as Record<string, unknown>
      if (programmeMeta.source === 'festival-programme' && bearadiseProgrammeHeld(n) && status !== 'rejected') {
        status = 'needs_review'
        confidence = 0.5
        warnings.push('W_FESTIVAL_PROGRAMME_PROMOTER_MEMBERSHIP')
      }
      if (status !== 'rejected' && validator === 'event' && cameoScope(item.source_name, {}, n)) {
        // Only the exact fixed public cinema cohort needs its raw receipt.
        const { data: capture, error: captureError } = await supabase.from('ingestion_staging')
          .select('raw_data').eq('id', item.id).eq('source_name', 'display-magazin').maybeSingle()
        if (captureError || cameoIdentityHeld(item.source_name, capture?.raw_data ?? {}, n)) {
          status = 'needs_review'; confidence = 0.5; warnings.push('W_DISPLAY_CAMEO_FILM_IDENTITY_REVIEW')
        }
      }
      if (status === 'approved' && programmeMeta.source === 'festival-programme' && programmeMeta.extraction_method === 'text') {
        status = 'needs_review'
        confidence = 0.5
        warnings.push('W_FESTIVAL_PROGRAMME_TEXT_REVIEW')
      }

      if (!dryRun) {
        const update: Record<string, unknown> = {
          ai_validation_status: status,
          ai_confidence_score:  confidence,
          ai_validation_result: classification
            ? { errors, warnings, quality, classification }
            : { errors, warnings, quality },
          ai_validated_at:      new Date().toISOString(),
          disposition:          status === 'rejected' ? 'rejected' : 'pending',
          review_status:        status === 'needs_review' ? 'pending_review' : 'auto',
          updated_at:           new Date().toISOString(),
        }
        // Persist any in-place normalization (e.g. HTML-stripped content for news)
        if (validator === 'news') {
          update.normalized_data = n
        }
        await supabase.from('ingestion_staging').update(update).eq('id', item.id)

        await supabase.from('ingestion_events').insert({
          staging_id: item.id,
          stage: 'validate',
          new_status: status,
          actor: 'pipeline-validate',
          payload: { errors, warnings, quality, confidence },
        })

        // Escalate rejections to review_queue so humans can rescue legitimate items
        if (status === 'needs_review') {
          await supabase.from('review_queue').insert({
            entity_type: 'ingestion_staging',
            entity_id: item.id,
            review_type: 'validate_flag',
            status: 'pending',
            details: { errors, warnings, quality, target_table: item.target_table },
          })
        }
      }

      if (status === 'approved') approved++
      else if (status === 'rejected') rejected++
      else needsReview++
     } catch (e) {
      // Per-item isolation: a single bad row (e.g. malformed nested object that
      // crashes a validator with TypeError) must NOT abort the batch.
      hardFailures++
      const msg = (e as Error).message
      console.error(`validate ${item.id}: ${msg}`)
      if (!dryRun) {
        await supabase.from('ingestion_staging').update({
          ai_validation_status: 'rejected',
          ai_confidence_score: 0,
          ai_validation_result: { errors: ['E_VALIDATOR_CRASH'], warnings: [], quality: 0, crash: msg },
          ai_validated_at: new Date().toISOString(),
          disposition: 'rejected',
          error_message: `validate crash: ${msg}`,
          updated_at: new Date().toISOString(),
        }).eq('id', item.id)
        await supabase.from('ingestion_events').insert({
          staging_id: item.id, stage: 'validate', new_status: 'rejected',
          actor: 'pipeline-validate', payload: { crash: msg },
        })
      }
      rejected++
     }
    }

    return jsonResponse({
      success: true,
      items: approved + needsReview,
      items_total: items.length,
      items_processed: approved + rejected + needsReview,
      items_failed: hardFailures,
      items_succeeded: approved,
      items_rejected: rejected,
      approved, rejected, needs_review: needsReview,
      dry_run: dryRun,
    }, 200, req)
  } catch (error) {
    console.error('pipeline-validate:', error)
    await logPipelineError(supabase, 'pipeline-validate', error, { severity: 'fatal' })
    return errorResponse((error as Error).message, 500, req)
  }
}))
