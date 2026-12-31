/**
 * Verifier-only bounded adaptation of the shared OpenAI client (main 3507f14f5d84363d39c90bb4e309e0956426b4c1).
 *
 * Token resolution order:
 *  1. Read-only active OAuth token; defer rather than rotate if refresh is required
 *  2. Fallback to `OPENAI_API_KEY` env var
 *
 * All edge functions should use `chatCompletion()` instead of direct fetch().
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { gatewayBaseUrl, gatewayHeaders } from '../_shared/ai-gateway.ts'
import { mapToCfModel } from '../_shared/cf-model-map.ts'
import { recordLlmUsage } from '../_shared/llm-usage-log.ts'
import { tryNvidia } from './bounded-llm-router.ts'
import { InvocationDeferred, requireBudget, waitWithinDeadline, withInvocationDeadline } from './strict-invocation-deadline.ts'

// ---------------------------------------------------------------------------
// AES-GCM encryption helpers (same pattern as manage-api-keys)
// ---------------------------------------------------------------------------

/**
 * Derive a 256-bit AES key from the master key using HKDF.
 * This avoids the zero-padding weakness when the key is shorter than 32 bytes.
 */
async function deriveKey(usage: KeyUsage[]): Promise<CryptoKey> {
  const masterKey = Deno.env.get('MASTER_ENCRYPTION_KEY')
  if (!masterKey) throw new Error('MASTER_ENCRYPTION_KEY not configured')
  if (masterKey.length < 32) {
    throw new Error('MASTER_ENCRYPTION_KEY must be at least 32 characters')
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(masterKey),
    'HKDF',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('queer-guide-hkdf-salt-v1\0\0\0\0\0\0\0\0\0'), info: new TextEncoder().encode('queer-guide-aes') },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  )
}

async function decrypt(encryptedBase64: string): Promise<string> {
  const key = await deriveKey(['decrypt'])

  const combined = new Uint8Array(
    atob(encryptedBase64).split('').map(c => c.charCodeAt(0)),
  )
  const iv = combined.slice(0, 12)
  const data = combined.slice(12)

  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
  return new TextDecoder().decode(decrypted)
}

/**
 * Get a valid OpenAI access token.
 *
 * 1. Read active OAuth token; defer before refresh if required
 * 2. Fall back to OPENAI_API_KEY only on the unchanged non-refresh path
 * 3. Throw if neither is available
 */
export async function getOpenAIAccessToken(supabase: SupabaseClient, strictDeadlineAt: number): Promise<string> {
  requireBudget(strictDeadlineAt)
  // 1. Try OAuth token from DB. This remains the existing read query.
  const tokenQuery = supabase
    .from('chatgpt_oauth_tokens')
    .select('id, access_token, refresh_token, expires_at, is_active')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const { data: tokenRow } = await withInvocationDeadline(strictDeadlineAt, 125_000, async (signal) => await tokenQuery.abortSignal(signal))

  if (tokenRow) {
    const now = new Date()
    const expiresAt = tokenRow.expires_at ? new Date(tokenRow.expires_at) : null

    // Token is still valid (with 5-minute buffer)
    if (!expiresAt || expiresAt.getTime() - now.getTime() > 5 * 60 * 1000) {
      try {
        const token = await decrypt(tokenRow.access_token)
        requireBudget(strictDeadlineAt)
        return token
      } catch (err) {
        if (err instanceof InvocationDeferred) throw err
        if (tokenRow.refresh_token) throw new InvocationDeferred()
        console.warn('Failed to decrypt OAuth token:', err)
      }
    }

    // Token expired or about to expire — defer before any refresh
    if (tokenRow.refresh_token) {
      // A bounded verifier never starts a rotation, whose acknowledgement or
      // durable write could exceed its deadline. No fallback on this deferral.
      throw new InvocationDeferred()
    }
  }

  // 2. Fall back to static API key as before only if we have not deferred.
  requireBudget(strictDeadlineAt)
  const apiKey = Deno.env.get('OPENAI_API_KEY')
  if (apiKey) return apiKey

  throw new Error(
    'No OpenAI credentials available. Configure OAuth via admin panel or set OPENAI_API_KEY.',
  )
}

// ---------------------------------------------------------------------------
// Chat Completion wrapper
// ---------------------------------------------------------------------------

export interface ChatCompletionOptions {
  model?: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  temperature?: number
  max_tokens?: number
  response_format?: { type: string }
  /** Edge function name, for llm_call_log attribution. */
  callerFn?: string
  /** Optional grouping key for llm_call_log (pipeline run, entity id). */
  contextKey?: string | null
  /**
   * How long this call may wait for an NVIDIA rate-limit slot before falling
   * back to Cloudflare. Omit to use the router's policy (0 for interactive
   * callers, NVIDIA_MAX_WAIT_MS otherwise).
   */
  waitMs?: number
  /** Wall-clock deadline (epoch ms) past which the router never sleeps. */
  deadlineAt?: number
  /** Opt-in hard deadline including request bodies and credential lookup. */
  strictDeadlineAt: number
  /** 'openai' sends this one call to OpenAI, skipping NVIDIA and Workers AI (same as USE_OPENAI=1). */
  backend?: 'openai'
}

export interface ChatCompletionResult {
  content: string
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
  model: string
}

// Cost-control defaults. The 8B model costs ~9x less per output token than the
// 70B and handles classification/extraction/normalization/relevance fine. The
// Model ids + tier map now live in cf-model-map.ts so llm-client.ts (the
// OpenAI-compat client behind the Anthropic shim) applies the SAME mapping.
// Re-exported because callers and tests import it from here.
export { mapToCfModel } from '../_shared/cf-model-map.ts'

/**
 * Coerce an LLM `content` field to a string. Workers AI (and occasionally the
 * OpenAI-compat layer) sometimes return an already-parsed object/array instead
 * of a JSON string; stringifying it lets the defensive JSON parsers downstream
 * handle every backend uniformly.
 */
function asContentString(raw: unknown): string {
  if (raw == null) return ''
  if (typeof raw === 'string') return raw
  try { return JSON.stringify(raw) } catch { return String(raw) }
}

function cfWorkersAiConfig(): { acct: string; apiKey: string } | null {
  const acct = Deno.env.get('CF_ACCOUNT_ID') || Deno.env.get('CLOUDFLARE_ACCOUNT_ID')
  const token = Deno.env.get('CF_AI_API_TOKEN') || Deno.env.get('CLOUDFLARE_API_TOKEN')
  if (!acct || !token) return null
  return { acct, apiKey: token }
}

/**
 * Make a chat completion request.
 *
 * Backend resolution:
 *  - If CF_ACCOUNT_ID + CF_AI_API_TOKEN (or the CLOUDFLARE_* aliases) are
 *    set, the request is routed to Cloudflare Workers AI's NATIVE /ai/run
 *    endpoint and the model is mapped via mapToCfModel(). (The OpenAI-compat
 *    /ai/v1/chat/completions endpoint hangs for these models — every flyer scan
 *    500'd with a 25s timeout after the CF-default switch on 2026-04-27. The
 *    native /ai/run endpoint is the same one the vision pass uses successfully.)
 *  - Otherwise, the legacy OpenAI path is used (OAuth token from DB or
 *    OPENAI_API_KEY env var).
 *
 * To force the legacy OpenAI path for a specific call, set USE_OPENAI=1.
 */
export async function chatCompletion(
  supabase: SupabaseClient,
  options: ChatCompletionOptions,
): Promise<ChatCompletionResult> {
  // Kill-switch: set AI_DISABLED=1 in the function env to instantly halt ALL
  // LLM spend (throws so circuit-breakered/defensive callers skip gracefully)
  // without waiting on a redeploy. Cost-runaway backstop — see invoice IN-72568830.
  if (Deno.env.get('AI_DISABLED') === '1') {
    throw new Error('AI_DISABLED: LLM inference halted via kill-switch')
  }
  const {
    model = 'gpt-4o-mini',
    messages,
    temperature = 0.3,
    max_tokens = 2000,
    response_format,
  } = options
  const forceOpenAI = Deno.env.get('USE_OPENAI') === '1' || options.backend === 'openai'
  const strictDeadlineAt = options.strictDeadlineAt
  requireBudget(strictDeadlineAt)
  const sleep = (ms: number) => waitWithinDeadline(strictDeadlineAt, Number.isFinite(ms) && ms > 0 ? ms : 0)

  // NVIDIA first. Returns { served: false } — never throws — when it is not
  // configured, disabled, excluded for this caller, circuit-open, out of rate
  // slots, or handed a model it must not serve; everything below then runs
  // exactly as it did before this provider existed. With NVIDIA_API_KEY unset
  // that check is the only added work, and the outgoing request is unchanged.
  //
  // USE_OPENAI=1 means "force the legacy OpenAI path", so it skips NVIDIA too.
  if (!forceOpenAI) {
    const nv = await tryNvidia(
      { messages, model, temperature, max_tokens },
      {
        callerFn: options.callerFn ?? 'chatCompletion',
        waitMs: options.waitMs,
        deadlineAt: options.deadlineAt,
        strictDeadlineAt,
      },
    )
    if (nv.served) {
      recordLlmUsage({
        fn: options.callerFn ?? 'chatCompletion',
        model: nv.model,
        tokensIn: nv.usage?.prompt_tokens,
        tokensOut: nv.usage?.completion_tokens,
        contextKey: options.contextKey ?? null,
        provider: 'nvidia',
      })
      return { content: nv.content, usage: nv.usage, model: nv.model }
    }
  }

  const cf = forceOpenAI ? null : cfWorkersAiConfig()
  const effectiveModel = cf ? mapToCfModel(model) : model

  // CF Workers AI: native /ai/run (proven-good). OpenAI: compat chat/completions.
  const endpoint = cf
    ? `https://api.cloudflare.com/client/v4/accounts/${cf.acct}/ai/run/${effectiveModel}`
    : `${gatewayBaseUrl('openai') ?? 'https://api.openai.com/v1'}/chat/completions`
  const accessToken = cf ? cf.apiKey : await getOpenAIAccessToken(supabase, strictDeadlineAt)
  requireBudget(strictDeadlineAt)

  const body: Record<string, unknown> = cf
    ? { messages, temperature, max_tokens }
    : { model: effectiveModel, messages, temperature, max_tokens, store: false }
  // Do NOT send response_format to CF Workers AI: json_object guided generation
  // hangs @cf/meta/llama-3.3-70b on BOTH the compat and native endpoints (25s
  // timeout). The model follows the prompt's "return ONLY valid JSON" instead,
  // and callers parse defensively. OpenAI honors response_format normally.
  if (!cf && response_format) body.response_format = response_format

  let lastError: Error | null = null
  // 45s ceiling: the 70B structuring call legitimately runs ~20-26s; 25s clipped it.
  const PER_CALL_TIMEOUT_MS = 45_000

  for (let attempt = 0; attempt < 3; attempt++) {
    // Hold the invocation signal through the response body and avoid retrying
    // a body parse/read failure as though it occurred before dispatch.
    let response: Response
    let strictBody: { data?: Awaited<ReturnType<Response['json']>>; errorText?: string }
    let strictHeadersReceived = false
    const request = (signal: AbortSignal) => fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(cf ? {} : gatewayHeaders({ fn: 'chatCompletion', backend: 'openai' })),
      },
      body: JSON.stringify(body),
      signal,
    })
    try {
      const bounded = await withInvocationDeadline(strictDeadlineAt, PER_CALL_TIMEOUT_MS, async (signal) => {
          const res = await request(signal)
          strictHeadersReceived = true
          if (res.ok) return { response: res, body: { data: await res.json() } }
          if (res.status === 429 || (res.status >= 502 && res.status <= 504)) {
            await res.body?.cancel()
            return { response: res, body: {} }
          }
          return { response: res, body: { errorText: await res.text() } }
        })
      response = bounded.response
      strictBody = bounded.body
    } catch (e) {
      if (e instanceof InvocationDeferred || strictHeadersReceived) throw e
      // A timed-out model call almost never succeeds on retry and would stack to
      // ~75s (3×25s) — surface it immediately instead.
      if ((e as Error).name === 'AbortError') {
        throw new Error(`${cf ? 'Workers AI' : 'OpenAI'} request timed out after ${PER_CALL_TIMEOUT_MS}ms`, { cause: e })
      }
      lastError = new Error((e as Error).message, { cause: e })
      if (attempt < 2) { await sleep(500 * (attempt + 1)); continue }
      throw lastError
    }
    if (response.ok) {
      const data = strictBody.data
      if (cf) {
        // Native CF shape: { result: { response, usage }, success }.
        // `result.response` is sometimes already a parsed OBJECT, not a string
        // (the model emitted JSON and the native endpoint pre-parsed it). The
        // downstream string parser then threw on `.match`/`.trim`, which
        // collapsed news enrichment to a 100% "unparseable" rate (0 success
        // 2026-06-06/07). Coerce to a JSON string so parseAIResponse works, and
        // treat empty/failed as retryable so the circuit breaker actually sees it.
        const cfContent = asContentString(data.result?.response)
        if (data.success === false || !cfContent.trim()) {
          lastError = new Error('Workers AI returned empty/failed result')
          if (attempt < 2) { await sleep(1000 * (attempt + 1)); continue }
          throw lastError
        }
        recordLlmUsage({
          fn: options.callerFn ?? 'chatCompletion',
          model: effectiveModel,
          tokensIn: data.result?.usage?.prompt_tokens,
          tokensOut: data.result?.usage?.completion_tokens,
          contextKey: options.contextKey ?? null,
          provider: 'cloudflare',
        })
        return {
          content: cfContent,
          usage: data.result?.usage,
          model: effectiveModel,
        }
      }
      const oaContent = asContentString(data.choices?.[0]?.message?.content)
      if (!oaContent.trim()) {
        lastError = new Error('OpenAI returned empty content')
        if (attempt < 2) { await sleep(1000 * (attempt + 1)); continue }
        throw lastError
      }
      recordLlmUsage({
        fn: options.callerFn ?? 'chatCompletion',
        model: data.model ?? effectiveModel,
        tokensIn: data.usage?.prompt_tokens,
        tokensOut: data.usage?.completion_tokens,
        contextKey: options.contextKey ?? null,
        provider: 'openai',
      })
      return {
        content: oaContent,
        usage: data.usage,
        model: data.model,
      }
    }

    // Rate limit — wait and retry
    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get('retry-after') || '30', 10)
      const waitMs = Math.min(retryAfter * 1000, 60000)
      console.warn(`OpenAI rate limited, waiting ${waitMs}ms (attempt ${attempt + 1}/3)`)
      await sleep(waitMs)
      lastError = new Error(`Rate limited (429)`)
      continue
    }

    // Upstream gateway / transient (502/503/504) — retry with backoff
    if (response.status >= 502 && response.status <= 504) {
      const waitMs = 1000 * (attempt + 1)
      console.warn(`OpenAI ${response.status}, retrying in ${waitMs}ms (attempt ${attempt + 1}/3)`)
      await sleep(waitMs)
      lastError = new Error(`Upstream ${response.status}`)
      continue
    }

    // Non-retryable error
    const errText = strictBody.errorText ?? ''
    throw new Error(`OpenAI API error ${response.status}: ${errText}`)
  }

  throw lastError || new Error('OpenAI request failed after retries')
}
