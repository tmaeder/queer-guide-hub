import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'
import { timingSafeEqual } from './timing-safe.ts'

const ALLOWED_ORIGINS = new Set<string>([
  'https://queer.guide',
  'https://www.queer.guide',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:8080',
])

const baseCorsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
}

/**
 * Build CORS headers with origin validation.
 * Returns the request origin only if it's in the allowlist.
 */
export function getCorsHeaders(req?: Request): Record<string, string> {
  // Optional: a server-to-server caller (cron, job-runner) sends no Origin, and
  // a helper that forgets to pass req must not turn every response into a 500.
  const origin = req?.headers.get('Origin') ?? ''
  return {
    ...baseCorsHeaders,
    Vary: 'Origin',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : '',
  }
}

/**
 * The request's Origin when it is one of ours, else `fallback`.
 *
 * Use this — never the raw header — whenever an Origin is turned into a URL
 * the visitor will be sent to (Stripe success/cancel URLs, email links, ...).
 * CORS only stops a BROWSER on another site from reading the response; a
 * direct request can set any Origin it likes, so a raw header would let anyone
 * mint a genuine queer.guide checkout that returns the payer to their domain.
 */
export function trustedOrigin(req: Request, fallback = 'https://queer.guide'): string {
  const origin = req.headers.get('Origin') ?? ''
  return ALLOWED_ORIGINS.has(origin) ? origin : fallback
}

/**
 * Quote a value for a PostgREST logic-tree filter (`.or()` / `and()`), where
 * `,` `(` `)` `.` are grammar. Unquoted, a value like `a.com,slug.neq.x`
 * adds its own condition. Double-quoted with `\` and `"` escaped, it is data.
 */
export function pgrstValue(v: unknown): string {
  return '"' + String(v ?? '').replace(/["\\]/g, (c) => '\\' + c) + '"'
}

/** Integer request param clamped to [1, max]; NaN/absent/negative → fallback. */
export function boundedInt(value: unknown, fallback: number, max: number): number {
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : Math.min(fallback, max)
}

export function getServiceClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )
}

export function getUserClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
  })
}

export function getAnonClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!
  )
}

/**
 * The one place every JSON body leaves through. On a 500 — the catch-all
 * where a caught `e.message` lands, carrying Postgres column/constraint names
 * (CWE-209) — an `error` field must be a snake_case code the handler chose
 * (e.g. 'upsert_failed'); free text is logged server-side and replaced.
 * 4xx and 502-504 pass through: those are the handler's own words
 * (validation, upstream or config status an admin needs).
 */
const ERROR_CODE_RE = /^[a-z][a-z0-9_]{0,63}$/
const GENERIC_ERROR = 'Internal server error'

export function jsonResponse(data: unknown, status: number, req: Request): Response {
  let body = data
  if (status === 500 && data && typeof data === 'object' && !Array.isArray(data)) {
    const err = (data as Record<string, unknown>).error
    if (typeof err === 'string' && err !== GENERIC_ERROR && !ERROR_CODE_RE.test(err)) {
      console.error('jsonResponse 500:', err)
      body = { ...(data as Record<string, unknown>), error: GENERIC_ERROR }
    }
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  })
}

/** Uniform error body `{ error, success: false }`; 500s are sanitised by jsonResponse. */
export function errorResponse(message: unknown, status: number, req: Request): Response {
  const msg = typeof message === 'string' && message.trim().length > 0 ? message : GENERIC_ERROR
  return jsonResponse({ error: msg, success: false }, status, req)
}

export function corsResponse(req: Request): Response {
  return new Response('ok', { headers: getCorsHeaders(req) })
}

/**
 * Verify the request comes from an authenticated admin user OR an internal
 * service-role call (e.g. workflow-dispatcher, cron). Service role tokens are
 * recognised by matching SUPABASE_SERVICE_ROLE_KEY and are granted full access
 * without a user lookup.
 */
export interface AdminContext {
  userId: string
  isServiceRole: boolean
  // The originating user that triggered a service-role call, when known.
  // Callers should set X-Original-Actor: <user-uuid> on internal invocations
  // that were initiated by a real admin (e.g. admin UI → workflow-dispatcher
  // → target function) so audit logs reflect the real actor rather than
  // a generic 'service-role'.
  originalActorId: string | null
}

/**
 * Internal-only invocation auth for endpoints that run with verify_jwt=false.
 * Returns true if the caller presented a valid INTERNAL_INVOKE_SECRET via the
 * X-Internal-Secret header (set by pg_cron via vault, or by workflow-dispatcher
 * when invoking target functions).
 *
 * Use as a soft gate alongside requireAdmin — if neither check passes, reject.
 * Returns false (not Response) so callers can decide their own auth fallback.
 */
export function hasInternalSecret(req: Request): boolean {
  const expected = Deno.env.get('INTERNAL_INVOKE_SECRET')
  if (!expected) return false
  return timingSafeEqual(req.headers.get('x-internal-secret'), expected)
}

/**
 * Strict gate for cron/internal-only functions (workflow-dispatcher, pipeline-executor).
 * Accepts: valid INTERNAL_INVOKE_SECRET header, service-role bearer token,
 * or authenticated admin user. Rejects everything else with 401/403.
 */
export async function requireInternalOrAdmin(
  req: Request,
  serviceClient: SupabaseClient,
): Promise<AdminContext | Response> {
  if (hasInternalSecret(req)) {
    const originalActor = req.headers.get('x-original-actor')
    return {
      userId: originalActor || 'cron',
      isServiceRole: true,
      originalActorId: originalActor && /^[0-9a-f-]{36}$/i.test(originalActor)
        ? originalActor
        : null,
    }
  }
  return requireAdmin(req, serviceClient)
}

/**
 * Like requireAdmin, but any of `roles` qualifies (user_roles has one row per
 * role and has_role_jwt matches exactly, with no hierarchy). Use for staff
 * tools the UI opens to editors/moderators: the /admin route guard defaults
 * to editor+, so an admin-only gate there would break the UI it serves.
 * Internal secret and service-role bearer pass, as with requireAdmin.
 */
export async function requireAnyRole(
  req: Request,
  serviceClient: SupabaseClient,
  roles: readonly string[],
): Promise<AdminContext | Response> {
  if (hasInternalSecret(req)) return { userId: 'internal', isServiceRole: true, originalActorId: null }
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return errorResponse('Missing authorization header', 401, req)
  if (timingSafeEqual(token, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))) {
    return { userId: 'service-role', isServiceRole: true, originalActorId: null }
  }
  const { data: userData, error: userError } = await serviceClient.auth.getUser(token)
  if (userError || !userData.user) return errorResponse('Invalid authorization', 401, req)
  const { data: rows } = await serviceClient
    .from('user_roles')
    .select('role')
    .eq('user_id', userData.user.id)
    .in('role', roles as string[])
    .limit(1)
  if (!rows || rows.length === 0) return errorResponse('Insufficient role', 403, req)
  return { userId: userData.user.id, isServiceRole: false, originalActorId: null }
}

export const STAFF_ROLES = ['admin', 'moderator', 'editor'] as const

export async function requireAdmin(
  req: Request,
  serviceClient: SupabaseClient
): Promise<AdminContext | Response> {
  // Internal invocations (pg_cron / enqueue_workflow direct invoke) authenticate
  // with X-Internal-Secret — the same trust level the workflow-dispatcher's
  // service-role bearer used to grant on this path.
  if (hasInternalSecret(req)) {
    return { userId: 'internal', isServiceRole: true, originalActorId: null }
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return errorResponse('Missing authorization header', 401, req)
  }

  const token = authHeader.replace('Bearer ', '')

  // Allow internal service-role invocations (workflow-dispatcher, cron, etc.)
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (timingSafeEqual(token, serviceRoleKey)) {
    const originalActor = req.headers.get('x-original-actor')
    return {
      userId: originalActor || 'service-role',
      isServiceRole: true,
      originalActorId: originalActor && /^[0-9a-f-]{36}$/i.test(originalActor)
        ? originalActor
        : null,
    }
  }

  const { data: userData, error: userError } = await serviceClient.auth.getUser(token)
  if (userError || !userData.user) {
    return errorResponse('Invalid authorization', 401, req)
  }

  const { data: roleData } = await serviceClient
    .from('user_roles')
    .select('role')
    .eq('user_id', userData.user.id)
    .eq('role', 'admin')
    .single()

  if (!roleData) {
    return errorResponse('Admin access required', 403, req)
  }

  return { userId: userData.user.id, isServiceRole: false, originalActorId: null }
}
