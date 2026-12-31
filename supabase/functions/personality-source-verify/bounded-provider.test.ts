import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { chatCompletion, getOpenAIAccessToken } from './bounded-openai-client.ts'
import { InvocationDeferred } from './strict-invocation-deadline.ts'

const ENV_KEYS = [
  'AI_DISABLED', 'USE_OPENAI', 'OPENAI_API_KEY', 'NVIDIA_API_KEY', 'NVIDIA_DISABLED',
  'NVIDIA_EXCLUDE_CALLERS', 'NVIDIA_MAX_WAIT_MS', 'NVIDIA_MODEL', 'NVIDIA_MODEL_STRONG',
  'CF_ACCOUNT_ID', 'CLOUDFLARE_ACCOUNT_ID', 'CF_AI_API_TOKEN', 'CLOUDFLARE_API_TOKEN',
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'AI_GATEWAY_NAME', 'AI_GATEWAY_TOKEN',
]
const base = { model: 'gpt-4o-mini', messages: [{ role: 'user' as const, content: 'synthetic' }], callerFn: 'personality-source-verify' }
const res = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
function hung(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}
function hangingBody(init?: RequestInit): Response {
  if (!init?.signal) throw new Error('Expected abort signal')
  const signal = init.signal
  return { ok: true, status: 200, json: () => hung(signal) } as unknown as Response
}
function client(tokenRow: unknown = null): Parameters<typeof chatCompletion>[0] {
  const result = { data: tokenRow }
  let signalAttached = false
  const q = {
    select: () => q, eq: () => q, order: () => q, limit: () => q,
    abortSignal: (signal: AbortSignal) => { assert(!signal.aborted); signalAttached = true; return q },
    // PostgrestBuilder returned by maybeSingle has no abortSignal method.
    maybeSingle: () => {
      assert(signalAttached)
      return Promise.resolve(result)
    },
  }
  return { from: () => q } as unknown as Parameters<typeof chatCompletion>[0]
}
const NV = { NVIDIA_API_KEY: 'synthetic-test', SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-test', CF_ACCOUNT_ID: 'synthetic', CF_AI_API_TOKEN: 'synthetic-test', NVIDIA_MAX_WAIT_MS: '0' }
async function withSyntheticEnv(
  env: Record<string, string>,
  handle: (url: string, init?: RequestInit) => Promise<Response> | Response,
  test: (calls: string[]) => Promise<void>,
) {
  const saved = new Map(ENV_KEYS.map(key => [key, Deno.env.get(key)]))
  const originalFetch = globalThis.fetch
  const calls: string[] = []
  for (const key of ENV_KEYS) Deno.env.delete(key)
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value)
  globalThis.fetch = async (input, init) => {
    const url = String(input); calls.push(url); return await handle(url, init)
  }
  try { await test(calls) }
  finally {
    globalThis.fetch = originalFetch
    for (const key of ENV_KEYS) Deno.env.delete(key)
    for (const [key,value] of saved) if (value !== undefined) Deno.env.set(key, value)
  }
}
Deno.test('expired OAuth is deferred without a refresh or alternate API key', async () => {
  await withSyntheticEnv({ OPENAI_API_KEY: 'synthetic-test' }, () => { throw new Error('Unexpected fetch') }, async calls => {
    const token = { id: 'synthetic', expires_at: new Date(Date.now() - 10000).toISOString(), refresh_token: 'opaque', access_token: 'opaque' }
    await assertRejects(() => getOpenAIAccessToken(client(token), Date.now() + 1000), InvocationDeferred)
    assertEquals(calls, [])
  })
})
Deno.test('OpenAI response body is bounded; no retry or invented use', async () => {
  await withSyntheticEnv({ OPENAI_API_KEY: 'synthetic-test' }, (_url, init) => hangingBody(init), async calls => {
    await assertRejects(() => chatCompletion(client(), { ...base, backend: 'openai', strictDeadlineAt: Date.now() + 120 }), InvocationDeferred)
    assertEquals(calls.length, 1)
  })
})
Deno.test('retry-after beyond deadline does not retry OpenAI', async () => {
  await withSyntheticEnv({ OPENAI_API_KEY: 'synthetic-test' }, () => res({ error: 'synthetic' }, 429, { 'retry-after': '60' }), async calls => {
    await assertRejects(() => chatCompletion(client(), { ...base, backend: 'openai', strictDeadlineAt: Date.now() + 300 }), InvocationDeferred)
    assertEquals(calls.length, 1)
  })
})
Deno.test('Cloudflare body expiry defers rather than choosing an alternate provider', async () => {
  await withSyntheticEnv({ CF_ACCOUNT_ID: 'synthetic', CF_AI_API_TOKEN: 'synthetic-test' }, (_url, init) => hangingBody(init), async calls => {
    await assertRejects(() => chatCompletion(client(), { ...base, strictDeadlineAt: Date.now() + 120 }), InvocationDeferred)
    assertEquals(calls.length, 1); assert(calls[0].includes('cloudflare'))
  })
})
Deno.test('uncertain NVIDIA debit never retries, refunds or falls back', async () => {
  await withSyntheticEnv(NV, (url, init) => {
    if (url.endsWith('circuit_breaker_check')) return res(true)
    if (url.endsWith('llm_rate_acquire')) { if (!init?.signal) throw new Error('Expected abort signal'); return hung(init.signal) }
    throw new Error('Unexpected synthetic network request')
  }, async calls => {
    await assertRejects(() => chatCompletion(client(), { ...base, strictDeadlineAt: Date.now() + 5250 }), InvocationDeferred)
    assertEquals(calls.filter(x => x.endsWith('llm_rate_acquire')).length, 1)
    assertEquals(calls.length, 2)
  })
})
Deno.test('NVIDIA caller deadline never reports global breaker failure or switches provider', async () => {
  await withSyntheticEnv(NV, (url, init) => {
    if (url.endsWith('circuit_breaker_check')) return res(true)
    if (url.endsWith('llm_rate_acquire')) return res({ granted: true })
    if (url.includes('nvidia.com')) return hangingBody(init)
    throw new Error('Unexpected synthetic network request')
  }, async calls => {
    await assertRejects(() => chatCompletion(client(), { ...base, strictDeadlineAt: Date.now() + 5250 }), InvocationDeferred)
    assertEquals(calls.length, 3); assert(!calls.some(x => x.includes('record_failure')))
  })
})
Deno.test('genuine NVIDIA 429 retains the existing Cloudflare fallback', async () => {
  await withSyntheticEnv(NV, url => {
    if (url.endsWith('circuit_breaker_check')) return res(true)
    if (url.endsWith('llm_rate_acquire')) return res({ granted: true })
    if (url.includes('nvidia.com')) return res({ error: 'synthetic 429' }, 429)
    if (url.includes('cloudflare')) return res({ success: true, result: { response: 'synthetic', usage: { prompt_tokens: 1, completion_tokens: 1 } } })
    if (url.endsWith('/llm_call_log')) return new Response(null, { status: 201 })
    throw new Error('Unexpected synthetic network request')
  }, async calls => {
    const value = await chatCompletion(client(), { ...base, strictDeadlineAt: Date.now() + 15000 })
    assertEquals(value.content, 'synthetic')
    assertEquals(calls.filter(x => x.endsWith('/llm_call_log')).length, 1)
    assert(!calls.some(x => x.includes('record_failure')))
  })
})
