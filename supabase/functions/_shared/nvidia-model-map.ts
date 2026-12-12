/**
 * NVIDIA NIM model ids, and the map from a caller-supplied name.
 *
 * Sibling of cf-model-map.ts, and deliberately the same shape: callers name a
 * model in whatever vocabulary their call site grew up with (`gpt-4o-mini`, a
 * `claude-*` name via the Anthropic shim, or an explicit `@cf/...` id), and the
 * map resolves it BY TIER. Same rule as Cloudflare: tier, never vendor.
 *
 * Ids verified against https://integrate.api.nvidia.com/v1/models (83 models,
 * unauthenticated, read 2026-08-29). Note what is NOT there: plain
 * `meta/llama-3.1-8b-instruct` and `meta/llama-3.3-70b-instruct` — the obvious
 * one-to-one swaps for the two Cloudflare tiers — are absent from the
 * catalogue. Every blog post about this API names them. Do not reintroduce
 * them from memory; re-read the endpoint.
 *
 * Both tiers are env-overridable so a retirement is a secret change, not a
 * deploy.
 */

import { CF_MODEL_STRONG } from './cf-model-map.ts'

/**
 * Cheap/fast tier — the counterpart of `@cf/meta/llama-3.1-8b-instruct-fast`.
 * A 30B MoE with ~3B active parameters (the `a3b` suffix).
 *
 * Was `nvidia/nemotron-nano-3-30b-a3b`, which 404s. It IS in the catalogue but
 * has no free endpoint on this account, and the catalogue does not say so —
 * only the 39 models badged "Free Endpoint" in the build.nvidia.com UI are
 * callable. Presence in `/v1/models` proves the id resolves, nothing more; the
 * 404 body names an internal function UUID and never the model.
 *
 * Measured against the real 1.8k-token city-agentic-enrich prompt, 2026-09-02:
 * 169 output tokens in 3s, valid JSON — WITH the thinking flag that
 * llm-router.ts sends. Without it, the identical call spends all 900 tokens on
 * a reasoning preamble and returns no JSON at all.
 */
export const NVIDIA_MODEL_DEFAULT = 'nvidia/nemotron-3.5-lightning-30b-a3b'

/**
 * Strong tier — the counterpart of `@cf/meta/llama-3.3-70b-instruct-fp8-fast`.
 * ~12B active parameters, one rung above lightning.
 *
 * Same measurement: 183 output tokens in 3s, valid JSON. The `openai/gpt-oss-*`
 * models answer correctly too, but take 15-35s against the 45s per-call ceiling
 * in llm-router.ts — rejected on latency, not on output quality.
 */
export const NVIDIA_MODEL_STRONG = 'nvidia/nemotron-3.5-super-vl-120b-a12b'
// Was 'nvidia/nemotron-3-super-120b-a12b': end of life 2026-10-03, HTTP 410 on
// every call since. The 3.5 successor is in /v1/models (read 2026-12-08) but
// was NOT measured against a real prompt from here (no key locally). If it
// 404s, llm-router.ts classifies that as model_unavailable and the caller
// falls back to Cloudflare without tripping the breaker.

/**
 * Cloudflare ids that mean "strong tier".
 *
 * This set is why the map cannot just fall through to the default. Three
 * callers in ai-enrichment.ts (`researchEnrichEventFromPage`,
 * `researchEnrichCityFromSources`, `researchEnrichVillageFromSources`) pass the
 * 70B id LITERALLY rather than a `claude-*` name, because under mapToCfModel an
 * `@cf/` id is an explicit opt-in that passes through untouched. Resolving those
 * to NVIDIA's cheap tier would silently demote the only three callers that ever
 * deliberately asked for a big model — the mirror image of the invoice
 * IN-72568830 bug, and just as invisible, since the call still succeeds and
 * returns plausible JSON.
 */
const CF_STRONG_IDS = new Set([
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-3.1-70b-instruct-fp8-fast',
  '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
])

/**
 * Cloudflare ids for tasks NVIDIA must not be handed at all.
 *
 * Vision and embedding calls take a different request shape and, for
 * embeddings, live in a fixed 1024-dim vector space that the whole search index
 * is built on. Neither belongs on this path. They are supposed to reach
 * Cloudflare through their own direct-fetch call sites and never touch the
 * router, but a future caller could route one here by accident, and silently
 * answering an embedding request with chat text is the kind of failure that
 * only shows up as bad search results weeks later.
 */
function isUnsupportedByNvidia(model: string): boolean {
  return /vision|embed|bge-|reranker|whisper|nemoguard/i.test(model)
}

/**
 * NVIDIA ids that no longer serve on this account. An env override naming one
 * is ignored in favour of the built-in default.
 *
 * Why this exists: the constant above was moved off the retired super model on
 * 2026-12-11, yet every strong-tier call kept going to
 * `nvidia/nemotron-3-super-120b-a12b` and getting HTTP 410. The deployed bundle
 * carried the new constant, so the old id came from the `NVIDIA_MODEL_STRONG`
 * secret, which a code change cannot see. Measured over 24h on 2026-12-12: 0
 * strong-tier calls served by NVIDIA, 2,456 by the Cloudflare 70B fallback.
 * The router reads a 410 as model_unavailable, so nothing failed and nothing
 * tripped the breaker; the tier was simply never used.
 */
export const RETIRED_NVIDIA_MODELS: ReadonlySet<string> = new Set([
  'nvidia/nemotron-3-super-120b-a12b', // end of life 2026-10-03, HTTP 410
  'nvidia/nemotron-nano-3-30b-a3b', // no free endpoint on this account, HTTP 404
])

const warnedRetired = new Set<string>()

function envModel(key: string, fallback: string): string {
  const v = Deno.env.get(key)?.trim()
  if (!v) return fallback
  if (RETIRED_NVIDIA_MODELS.has(v)) {
    if (!warnedRetired.has(key)) {
      warnedRetired.add(key)
      console.warn(`[nvidia-model-map] ${key}=${v} is retired; using ${fallback}. Clear or update the secret.`)
    }
    return fallback
  }
  return v
}

/**
 * Map a caller-supplied model name to an NVIDIA NIM id, or null when NVIDIA
 * must not serve this request.
 *
 * A null is not a failure — it is the honest answer for a vision or embedding
 * model, and the router reads it as "skip NVIDIA, go to Cloudflare".
 */
export function mapToNvidiaModel(model: string): string | null {
  if (isUnsupportedByNvidia(model)) return null

  const strong = envModel('NVIDIA_MODEL_STRONG', NVIDIA_MODEL_STRONG)
  const dflt = envModel('NVIDIA_MODEL', NVIDIA_MODEL_DEFAULT)

  // An explicit Cloudflare strong-tier id, or the configured CF strong model.
  if (CF_STRONG_IDS.has(model)) return strong
  if (model === (Deno.env.get('CF_AI_MODEL_STRONG') || CF_MODEL_STRONG)) return strong

  // Anthropic names, mapped by tier exactly as mapToCfModel does. `claude-haiku`
  // IS the cheap tier and ten of the eleven shim callers pass it; treating every
  // `claude-` name as a request for the big model is the documented way to
  // promote all ten by accident.
  if (/^claude-(sonnet|opus)/.test(model)) return strong

  // Any other Cloudflare id is a cheap-tier opt-in.
  if (model.startsWith('@cf/')) return dflt

  // Already an NVIDIA-style `vendor/model` id — an explicit opt-in, passed
  // through. Checked after the `@cf/` arm so a Cloudflare id (which also
  // contains a slash) can never reach this branch.
  if (model.includes('/')) return model

  return dflt
}
