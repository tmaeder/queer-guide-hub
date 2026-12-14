import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
} from '../_shared/supabase-client.ts'
import { withErrorReporting } from '../_shared/report-api-error.ts'
import { checkWebsite } from '../_shared/website-proof.ts'

// ============================================================
// listing-website-proof — check that a claimant placed their code on the
// listing's website, then verify (or queue) the ownership claim.
//
//   POST { type, id }   Authorization: Bearer <user JWT>
//     -> { status: 'verified'|'pending', claim_id, review_reason }
//      | { status: 'not_found'|'fetch_failed'|'unsafe_url' }
//      | 429 { status: 'too_many_checks' }
//
// The user JWT only identifies the caller; every database call goes through the
// service-only RPCs in 99991797200347_listing_claim_website_proof.sql.
// ============================================================

const TYPES = new Set(['organizations', 'venues', 'hotels'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return corsResponse(req)
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req)

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return errorResponse('Unauthorized', 401, req)
  const service = getServiceClient()
  const { data: userData, error: userErr } = await service.auth.getUser(token)
  const userId = userData?.user?.id
  if (userErr || !userId) return errorResponse('Unauthorized', 401, req)

  let body: { type?: unknown; id?: unknown }
  try {
    body = await req.json()
  } catch {
    return errorResponse('Invalid JSON', 400, req)
  }
  const type = typeof body.type === 'string' ? body.type : ''
  const id = typeof body.id === 'string' ? body.id : ''
  if (!TYPES.has(type) || !UUID.test(id)) return errorResponse('Invalid listing', 400, req)

  // The check slot is spent only once the code lookup succeeded.
  const { data: target, error: targetErr } = await service.rpc('listing_claim_website_code_for', {
    p_type: type,
    p_id: id,
    p_user: userId,
  })
  if (targetErr || !target) return errorResponse('Get your code first', 404, req)
  const { code, website } = target as { code: string; website: string }

  const { data: allowed, error: limitErr } = await service.rpc('listing_claim_website_check_allowed', {
    p_user: userId,
    p_type: type,
    p_id: id,
  })
  if (limitErr) return jsonResponse({ error: 'rate_limit_failed' }, 500, req)
  if (allowed !== true) return jsonResponse({ status: 'too_many_checks' }, 429, req)

  const result = await checkWebsite(website, code)
  if (result === 'meta' || result === 'file') {
    const { data, error } = await service.rpc('verify_listing_claim_by_website', {
      p_type: type,
      p_id: id,
      p_user: userId,
      p_method: result,
      // the website that was fetched; the RPC refuses if the listing's website changed since
      p_website: website,
    })
    if (error) return errorResponse(error.message, 409, req)
    return jsonResponse(data, 200, req)
  }

  const { error: recordErr } = await service.rpc('record_listing_claim_website_check', {
    p_type: type,
    p_id: id,
    p_user: userId,
    p_result: result,
  })
  if (recordErr) console.error('record_listing_claim_website_check:', recordErr.message)
  return jsonResponse({ status: result }, 200, req)
}

Deno.serve(withErrorReporting('listing-website-proof', handler))
