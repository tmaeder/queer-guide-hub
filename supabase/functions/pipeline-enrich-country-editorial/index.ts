// pipeline-enrich-country-editorial — generates editorial content (hook + long
// paragraph) for countries that have none, grounded in their factual + LGBTI
// legal data. Country prose is always queued for human review; confidence and
// safety sensitivity prioritize the queue but never bypass it.
//
// LLM-gated (circuit-broken). Auth: X-Internal-Secret (dispatcher/cron) or admin.
// Body: { batch_size?, dry_run?, country_ids? }

import {
  getServiceClient,
  requireInternalOrAdmin,
  jsonResponse,
  errorResponse,
  corsResponse,
} from '../_shared/supabase-client.ts';
import { withCircuitBreaker, CircuitOpenError } from '../_shared/circuit-breaker.ts';
import { llmChatCompletion } from '../_shared/llm-client.ts';
import { computeConfidence, type ConfidenceFactor } from '../_shared/confidence-scoring.ts';
import {
  isSafetySensitiveCountry,
  AUTO_PUBLISH_CONFIDENCE,
  type CriminalizationLike,
} from '../_shared/editorial-confidence.ts';
import { hookWithCurrentLegalYear, type CountryRights } from '../_shared/rights/hook-year.ts';

const STEP = 'editorial';
const BREAKER = 'llm.editorial';
const DEFAULT_BATCH = 8;
const MAX_BATCH = 25;

const SYSTEM = `You write editorial content for an LGBTQ+ travel guide, in a direct factual voice.

Produce two things for the given country:
1. "hook": ONE line, max 120 characters, no trailing period. A concrete, specific pull line.
2. "long": 3 to 5 sentences. Cover what makes the country notable for LGBTQ+ travelers,
   one accurate safety/legality note (use the provided legal context — never contradict it),
   and one geographic anchor from the supplied facts (normally the capital).

Rules (hard):
- Banned words: discover, explore, unlock, curated, journey, amazing, tailored, personalized, vibrant, charming, hidden gem, must-see.
- No metaphors, no marketing fluff, no second person ("you / your").
- State a year for a law only if the legal context gives it, and only that year.
- Never overstate safety. If the legal context says criminalized, say so plainly.
- Every country-specific factual statement must be supported by the supplied facts.
- Never invent or infer events, neighborhoods, venues, communities, local attitudes,
  language primacy, or cultural scenes. Do not call a place tolerant, welcoming, open,
  safe, or dangerous unless that exact assessment is supplied.

Output JSON only: {"hook":"...","long":"..."} — no prose, no markdown.`;

interface Candidate {
  id: string;
  code: string;
  name: string;
  capital: string | null;
  population: number | null;
  currency: string | null;
  languages: string[] | null;
  equality_score: number | null;
  region_name: string | null;
  crim: CriminalizationLike | null;
  same_sex_unions: string | null;
  rights: CountryRights;
  has_description: boolean;
  has_hook: boolean;
  field_provenance: Record<string, Record<string, unknown>>;
  enrichment_status: Record<string, unknown>;
}

function parseJson(s: string): { hook?: string; long?: string } | null {
  try {
    return JSON.parse(s);
  } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

function sentenceCount(text: string): number {
  return text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

const BANNED_EDITORIAL =
  /\b(discover|explore|unlock|curated|journey|amazing|tailored|personalized|vibrant|charming|hidden gem|must-see)\b/i;
const SECOND_PERSON = /\b(you|your|yours)\b/i;

function normalizeMarketingLanguage(value: string): string {
  return value
    .replace(/\bhidden gem\b/gi, 'notable place')
    .replace(/\bmust-see\b/gi, 'notable')
    .replace(/\bdiscover\b/gi, 'find')
    .replace(/\bexplore\b/gi, 'visit')
    .replace(/\bunlock\b/gi, 'access')
    .replace(/\bcurated\b/gi, 'selected')
    .replace(/\bjourney\b/gi, 'trip')
    .replace(/\bamazing\b/gi, 'notable')
    .replace(/\b(?:tailored|personalized)\b/gi, 'specific')
    .replace(/\b(?:vibrant|charming)\s+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function editorialValidationIssues(hook: string, long: string): string[] {
  const issues: string[] = [];
  const combined = `${hook} ${long}`;
  const sentences = sentenceCount(long);
  if (hook.length > 120) issues.push('hook_over_120');
  if (hook.endsWith('.')) issues.push('hook_trailing_period');
  if (sentences < 3 || sentences > 5) issues.push('sentence_count');
  if (BANNED_EDITORIAL.test(combined)) issues.push('banned_language');
  if (SECOND_PERSON.test(combined)) issues.push('second_person');
  return issues;
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function legalContext(c: Candidate): string {
  const crim = c.crim ?? {};
  const legal =
    crim.legal === false
      ? `same-sex activity CRIMINALIZED${crim.penalty ? ` (${crim.penalty})` : ''}`
      : crim.legal === true
        ? 'same-sex activity legal'
        : 'legal status unknown';
  let unions = 'n/a';
  if (c.same_sex_unions) {
    try {
      const u = JSON.parse(c.same_sex_unions);
      unions = (u.summary as string) || c.same_sex_unions;
      if (u.marriage === 'Yes' && u.marriage_since)
        unions += `, marriage in force nationwide since ${u.marriage_since}`;
      if (u.civil_union === 'Yes' && u.civil_union_since)
        unions += `, civil unions since ${u.civil_union_since}`;
    } catch {
      unions = c.same_sex_unions;
    }
  }
  return `equality_score=${c.equality_score ?? 'n/a'}; ${legal}; same-sex unions: ${unions}`;
}

/** Published hooks follow the rights data: an ILGA update or a wrong year corrects them. */
async function correctPublishedHooks(
  supabase: ReturnType<typeof getServiceClient>,
  dryRun: boolean,
  ids: string[] | null,
) {
  let q = supabase
    .from('countries')
    .select('id, name, editorial_hook, lgbti_criminalization, lgbti_same_sex_unions')
    .is('duplicate_of_id', null)
    .not('editorial_hook', 'is', null);
  if (ids?.length) q = q.in('id', ids);
  const { data, error } = await q;
  if (error) return { corrected: [], errors: [error.message] };
  const corrected: Array<{ name: string; from: string; to: string | null }> = [];
  const errors: string[] = [];
  for (const row of data ?? []) {
    const from = row.editorial_hook as string;
    const to = hookWithCurrentLegalYear(from, row);
    if (to === from.trim()) continue;
    if (!dryRun) {
      const { error: upErr } = await supabase
        .from('countries')
        .update({ editorial_hook: to })
        .eq('id', row.id)
        .eq('editorial_hook', from);
      if (upErr) {
        errors.push(`${row.name}: ${upErr.message}`);
        continue;
      }
    }
    corrected.push({ name: row.name as string, from, to });
  }
  return { corrected, errors };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return corsResponse(req);

  const supabase = getServiceClient();
  const auth = await requireInternalOrAdmin(req, supabase);
  if (auth instanceof Response) return auth;

  const body = await req.json().catch(() => ({}));
  const batchSize = Math.min(MAX_BATCH, Math.max(1, Number(body.batch_size ?? DEFAULT_BATCH)));
  const dryRun = body.dry_run === true;
  const countryIds: string[] | null = Array.isArray(body.country_ids) ? body.country_ids : null;

  const hooks = await correctPublishedHooks(supabase, dryRun, countryIds);
  if (hooks.errors.length) return errorResponse(`hook check: ${hooks.errors.join('; ')}`, 500, req);

  // Candidates: countries missing the editorial hook, never already published/queued.
  // Best-grounded first (richer countries auto-publish; sparse ones fall to review).
  // Skip non-serviceable territories (shell_status) — they have no LGBTQ+ content to write about.
  let q = supabase
    .from('countries')
    .select(
      'id, code, name, capital, population, currency, languages, equality_score, description, editorial_hook, enrichment_status, field_provenance, lgbti_criminalization, lgbti_same_sex_unions, regions(name)',
    )
    .is('duplicate_of_id', null)
    .eq('shell_status', 'real')
    // Hook-less countries AND countries with a NULL/empty description (those may
    // already have a hook from an earlier import — it is never overwritten below).
    .or('editorial_hook.is.null,description.is.null,description.eq.')
    .order('content_completeness_score', { ascending: false, nullsFirst: false })
    // Wide window: already-queued countries stay hook-null and rank high (good data,
    // held for review), so a small window starves fresh candidates. Fetch all hook-null
    // rows and let the post-filter below drop already-handled ones before slicing.
    .limit(300);
  if (countryIds?.length) q = q.in('id', countryIds);

  const { data: rows, error } = await q;
  if (error) return errorResponse(`load: ${error.message}`, 500, req);
  if (!rows?.length)
    return jsonResponse(
      { success: true, generated: 0, hooks, message: 'nothing to enrich' },
      200,
      req,
    );

  // Drop countries already published/under-review in enrichment_status, or with an
  // open draft, so we never double-queue.
  const ids = rows.map((r: { id: string }) => r.id);
  const { data: openDrafts } = await supabase
    .from('editorial_drafts')
    .select('entity_id')
    .eq('entity_type', 'country')
    .in('status', ['pending', 'approved'])
    .in('entity_id', ids);
  const skip = new Set((openDrafts ?? []).map((d: { entity_id: string }) => d.entity_id));

  const candidates: Candidate[] = rows
    .filter((r: Record<string, unknown>) => {
      if (skip.has(r.id as string)) return false;
      const ed = ((r.enrichment_status ?? {}) as Record<string, { state?: string }>).editorial;
      return !(ed?.state === 'published' || ed?.state === 'review');
    })
    .slice(0, batchSize)
    .map((r: Record<string, unknown>) => ({
      id: r.id as string,
      code: (r.code as string) ?? '',
      name: (r.name as string) ?? '',
      capital: (r.capital as string) ?? null,
      population: (r.population as number) ?? null,
      currency: (r.currency as string) ?? null,
      languages: (r.languages as string[]) ?? null,
      equality_score: (r.equality_score as number) ?? null,
      region_name: (r.regions as { name?: string } | null)?.name ?? null,
      crim: (r.lgbti_criminalization as CriminalizationLike) ?? null,
      same_sex_unions: (r.lgbti_same_sex_unions as string) ?? null,
      rights: r as CountryRights,
      has_description:
        typeof r.description === 'string' && (r.description as string).trim().length > 0,
      has_hook:
        typeof r.editorial_hook === 'string' && (r.editorial_hook as string).trim().length > 0,
      field_provenance: (r.field_provenance as Candidate["field_provenance"]) ?? {},
      enrichment_status: (r.enrichment_status as Record<string, unknown>) ?? {},
    }));

  if (candidates.length === 0)
    return jsonResponse(
      { success: true, generated: 0, hooks, message: 'all candidates already handled' },
      200,
      req,
    );

  let queued = 0,
    failed = 0,
    circuitOpen = false;
  const results: Array<Record<string, unknown>> = [];

  for (const c of candidates) {
    const started = Date.now();
    const grounding = [
      c.capital,
      c.population,
      c.currency,
      c.languages?.length,
      c.region_name,
    ].filter(Boolean).length;
    const userMsg = [
      `Country: ${c.name}`,
      c.capital ? `Capital: ${c.capital}` : null,
      c.region_name ? `Region: ${c.region_name}` : null,
      c.population ? `Population: ${c.population}` : null,
      c.currency ? `Currency: ${c.currency}` : null,
      c.languages?.length ? `Languages: ${c.languages.slice(0, 4).join(', ')}` : null,
      `Legal context: ${legalContext(c)}`,
      '',
      'Write the hook and long paragraph.',
    ]
      .filter((x) => x !== null)
      .join('\n');

    let hook: string;
    let long: string;
    try {
      const res = await withCircuitBreaker(supabase, BREAKER, () =>
        llmChatCompletion({
          callerFn: 'pipeline-enrich-country-editorial',
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: userMsg },
          ],
          temperature: 0.4,
          max_tokens: 600,
          timeoutMs: 30_000,
          retries: 2,
        }),
      );
      const parsed = parseJson(res.content);
      // A terminal period is purely mechanical house style, so normalize it
      // before validation instead of wasting a new model call.
      hook = normalizeMarketingLanguage((parsed?.hook ?? '').trim().replace(/\.$/, ''));
      long = normalizeMarketingLanguage((parsed?.long ?? '').trim());
    } catch (e) {
      if (e instanceof CircuitOpenError) {
        circuitOpen = true;
        break;
      }
      failed++;
      results.push({ id: c.id, name: c.name, status: 'llm_error', error: (e as Error).message });
      continue;
    }

    if (!hook || !long) {
      failed++;
      results.push({ id: c.id, name: c.name, status: 'empty_output' });
      continue;
    }

    const checkedHook = hookWithCurrentLegalYear(hook, c.rights);
    if (!checkedHook) {
      failed++;
      results.push({ id: c.id, name: c.name, status: 'legal_year_unconfirmed' });
      continue;
    }
    hook = checkedHook;
    const validationIssues = editorialValidationIssues(hook, long);
    if (validationIssues.length) {
      failed++;
      results.push({ id: c.id, name: c.name, status: 'validation_failed', issues: validationIssues });
      continue;
    }

    // Confidence: grounding richness + output validity + legal context presence.
    const sc = sentenceCount(long);
    const validityScore = (hook.length <= 120 ? 0.5 : 0) + (sc >= 3 && sc <= 5 ? 0.5 : 0);
    const factors: ConfidenceFactor[] = [
      {
        name: 'grounding',
        score: Math.min(1, grounding / 5),
        weight: 0.4,
        label: 'Factual grounding',
      },
      { name: 'output_validity', score: validityScore, weight: 0.4, label: 'Output validity' },
      {
        name: 'legal_context',
        score: c.equality_score != null ? 1 : 0.5,
        weight: 0.2,
        label: 'Legal context',
      },
    ];
    const conf = computeConfidence(factors, {
      auto_correct: AUTO_PUBLISH_CONFIDENCE,
      needs_review: 0.5,
    });
    const safetySensitive = isSafetySensitiveCountry(c.crim);
    const at = new Date().toISOString();
    const status = {
      ...c.enrichment_status,
      editorial: {
        state: 'review',
        confidence: conf.score,
        reason: safetySensitive ? 'safety_sensitive' : 'human_review_required',
        at,
      },
    };
    const rightsProvenance = c.field_provenance.rights ?? {};
    const identityProvenance = c.field_provenance.identity ?? {};
    const sourceHash = await sha256(userMsg);
    const citations = [
      {
        label: 'ILGA World Database',
        url: 'https://database.ilga.org/',
        role: 'rights',
        source: rightsProvenance.source ?? 'ilga',
        source_ref: c.code,
        observed_at: rightsProvenance.observed_at ?? rightsProvenance.imported_at ?? at,
        claims: { legal_context: legalContext(c) },
      },
      {
        label: 'REST Countries',
        url: `https://restcountries.com/v3.1/alpha/${c.code.toLowerCase()}`,
        role: 'country_facts',
        source: identityProvenance.source ?? 'rest-countries',
        source_ref: c.code,
        observed_at: identityProvenance.observed_at ?? identityProvenance.imported_at ?? at,
        claims: {
          capital: c.capital,
          population: c.population,
          currency: c.currency,
          languages: c.languages,
          region: c.region_name,
        },
      },
    ];

    if (dryRun) {
      results.push({
        id: c.id,
        name: c.name,
        action: 'would_review',
        confidence: conf.score,
        safety_sensitive: safetySensitive,
      });
      queued++;
      continue;
    }

    let logStatus = 'done';
    const { error: dErr } = await supabase.from('editorial_drafts').insert({
      entity_type: 'country',
      entity_id: c.id,
      draft_hook: hook,
      draft_long: long,
      status: 'pending',
      model: 'completeness-engine',
      citations,
      source_hash: sourceHash,
      reviewer_note: safetySensitive
        ? 'safety-sensitive: human review required'
        : `human review required (confidence ${conf.score})`,
    });
    await supabase.from('countries').update({ enrichment_status: status }).eq('id', c.id);
    if (dErr) {
      failed++;
      logStatus = 'failed';
    } else queued++;
    results.push({
      id: c.id,
      name: c.name,
      action: 'queued_for_review',
      confidence: conf.score,
      reason: safetySensitive ? 'safety' : 'human_review',
    });

    await supabase.from('enrichment_log').insert({
      entity_type: 'country',
      entity_id: c.id,
      step: STEP,
      status: logStatus,
      duration_ms: Date.now() - started,
    });
  }

  return jsonResponse(
    {
      success: true,
      published: 0,
      queued,
      failed,
      circuit_open: circuitOpen,
      dry_run: dryRun,
      candidates: candidates.length,
      hooks,
      results,
    },
    200,
    req,
  );
});
