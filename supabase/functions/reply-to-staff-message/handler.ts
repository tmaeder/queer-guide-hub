import { corsResponse, getServiceClient, jsonResponse } from '../_shared/supabase-client.ts';
import { dispatchEmail, type OutboxRow } from '../_shared/email-outbox.ts';

type Database = ReturnType<typeof getServiceClient>;
interface Dependencies { db: Database; dispatch?: typeof dispatchEmail; }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function response(req: Request, body: unknown, status: number) {
  const result = jsonResponse(body, status, req);
  result.headers.set('Cache-Control', 'no-store');
  return result;
}
export async function handleStaffReply(req: Request, dependencies?: Dependencies): Promise<Response> {
  if (req.method === 'OPTIONS') return corsResponse(req);
  if (req.method !== 'POST') return response(req, { error: 'Method not allowed' }, 405);
  const token = /^Bearer (.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) return response(req, { error: 'Unauthorized' }, 401);
  try {
    const db = dependencies?.db ?? getServiceClient();
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth.user) return response(req, { error: 'Unauthorized' }, 401);
    const roles = await db.from('user_roles').select('role').eq('user_id', auth.user.id).eq('role', 'admin').limit(1);
    if (roles.error || !roles.data?.length) return response(req, { error: 'Administrator access required' }, 403);
    // Bound the body before parsing; clients choose only a source reference, never recipients or headers.
    const reader = req.body?.getReader();
    if (!reader) return response(req, { error: 'Invalid reply' }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32_000) { await reader.cancel(); return response(req, { error: 'Reply too large' }, 413); }
      chunks.push(value);
    }
    const raw = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { raw.set(chunk, offset); offset += chunk.byteLength; }
    const body = JSON.parse(new TextDecoder().decode(raw));
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !['request_id','source_type','source_id','body'].includes(key)) ||
      typeof body.request_id !== 'string' || !uuid.test(body.request_id) ||
      typeof body.source_id !== 'string' || !uuid.test(body.source_id) ||
      !['email','contact','report'].includes(body.source_type) ||
      typeof body.body !== 'string' || !body.body.trim() || body.body.length > 5000 || body.body.includes('\0')) {
      return response(req, { error: 'Invalid reply' }, 400);
    }
    const prepared = await db.rpc('staff_reply_prepare', {
      p_actor: auth.user.id, p_request: body.request_id, p_source_type: body.source_type,
      p_source_id: body.source_id, p_body: body.body.trim(),
    });
    if (prepared.error || !prepared.data) {
      const known: Record<string, [number,string]> = {
        no_reply_address: [422,'No reply address was supplied for this message.'],
        message_not_found: [404,'Original message not found.'],
        reply_request_conflict: [409,'This saved reply has different content. Check Sent before sending again.'],
        admin_required: [403,'Administrator access required.'],
        invalid_reply: [400,'Invalid reply.'],
      };
      const [status,error] = known[prepared.error?.message ?? ''] ?? [503,'Reply could not be saved. Retry the same reply.'];
      return response(req, { error }, status);
    }
    let current = prepared.data;
    try {
      if (['queued','processing'].includes(current.status)) {
        const claim = await db.rpc('email_claim', { p_limit: 1, p_id: current.outbox_id });
        if (claim.error) throw new Error('claim_failed');
        if (claim.data?.[0]) await (dependencies?.dispatch ?? dispatchEmail)(db, claim.data[0] as OutboxRow);
      }
      const latest = await db.rpc('staff_reply_status', { p_actor: auth.user.id, p_request: body.request_id });
      if (latest.error || !latest.data) throw new Error('status_unavailable');
      current = latest.data;
    } catch {
      current = { ...current, status: 'pending', provider_id: null };
    }
    const sent = ['accepted','delivered'].includes(current.status) && !!current.provider_id;
    const failed = ['failed','bounced','suppressed','complained'].includes(current.status);
    return response(req, { ...current, saved: true, sent,
      ...(failed ? { error: 'Reply was not delivered. Its saved delivery status is shown in Sent.' } : {}),
    }, failed ? 422 : sent ? 200 : 202);
  } catch (error) {
    return response(req, { error: error instanceof SyntaxError ? 'Invalid reply' : 'Reply could not be saved. Retry the same reply.' }, error instanceof SyntaxError ? 400 : 503);
  }
}
