/**
 * call-join — issue a Cloudflare RealtimeKit token for a group, trip or 1:1 call.
 *
 * Input (POST JSON): { context_type: 'group' | 'trip' | 'conversation', context_id: uuid }
 * Output: { token: string, expires_on: string, host: boolean }
 * Errors: 404 not a member · 409 call_full · 429 rate_limited
 *
 * Only members may join: a group_memberships row, or an accepted trip member
 * (tripAccess 'read' | 'edit'; a public trip does not let strangers into the
 * call), or a participant in a direct or match conversation when neither
 * side has blocked the other. Each group, trip or conversation has one
 * persistent meeting (table call_rooms).
 *
 * Who is in a call right now comes from call_participants, which the
 * call-webhook function keeps up to date. It is used to:
 *   - cap a call at MAX_PARTICIPANTS;
 *   - keep someone out of a group or trip call while a person they blocked,
 *     or who blocked them, is in it (answered as "not found");
 *   - ring the other person when a 1:1 call starts (call_rings + push).
 *
 * Group admins and moderators and the trip owner join as hosts
 * (`group_call_host`: can mute and remove people). Everyone else uses
 * `group_call_participant`. Neither preset can record. Tokens last 4 hours.
 */

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';
import { getCorsHeaders } from '../_shared/supabase-client.ts';
import { tripAccess } from '../_shared/trip-access.ts';
import { checkUserRateLimit } from '../_shared/user-rate-limit.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CF_ACCOUNT_ID = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '';
const CF_API_TOKEN = Deno.env.get('REALTIMEKIT_API_TOKEN') ?? Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '';
const RTK_APP_ID = Deno.env.get('REALTIMEKIT_APP_ID') ?? '';
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
const MAX_PARTICIPANTS = 8;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rtk<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/realtime/kit/${RTK_APP_ID}${path}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(`realtimekit ${path} ${res.status}: ${JSON.stringify(json?.errors ?? json).slice(0, 300)}`);
  }
  return json.data as T;
}

/** True when `userId` blocked, or was blocked by, any of `others`. */
async function blockedWithAny(admin: SupabaseClient, userId: string, others: string[]): Promise<boolean> {
  if (others.length === 0) return false;
  const list = others.join(',');
  const { count } = await admin
    .from('user_relationships')
    .select('id', { count: 'exact', head: true })
    .eq('relationship_type', 'block')
    .or(
      `and(user_id.eq.${userId},target_user_id.in.(${list})),and(target_user_id.eq.${userId},user_id.in.(${list}))`,
    );
  return (count ?? 0) > 0;
}

// 1:1 calls only: a direct or dating-match conversation the caller is in,
// with no block in either direction. Returns both participant ids.
async function canCallInConversation(
  admin: SupabaseClient,
  conversationId: string,
  userId: string,
): Promise<string[] | null> {
  const { data: conv } = await admin
    .from('conversations')
    .select('conversation_type, system_kind')
    .eq('id', conversationId)
    .maybeSingle();
  if (!conv || !['direct', 'match'].includes(conv.conversation_type) || conv.system_kind) return null;
  const { data: parts } = await admin
    .from('conversation_participants')
    .select('user_id')
    .eq('conversation_id', conversationId);
  const ids: string[] = (parts ?? []).map((p) => String(p.user_id));
  if (ids.length !== 2 || !ids.includes(userId)) return null;
  const otherId = ids.find((id) => id !== userId)!;
  return (await blockedWithAny(admin, userId, [otherId])) ? null : ids;
}

const nameOf = (p: { display_name?: string | null; username?: string | null } | null | undefined) =>
  p?.display_name || p?.username || 'Member';

Deno.serve(async (req) => {
  const cors = { ...getCorsHeaders(req), 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, 'content-type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN || !RTK_APP_ID) return json({ error: 'calls not configured' }, 503);

  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ error: 'missing auth' }, 401);
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: userResp } = await admin.auth.getUser(jwt);
  const userId = userResp?.user?.id;
  if (!userId) return json({ error: 'invalid auth' }, 401);

  // The JWT was verified above, so the limiter's unverified `sub` read is safe.
  // 20 joins per 10 minutes: plenty for rejoining, too few to spam rings.
  if (!(await checkUserRateLimit(req, 'call-join', 20, 600))) return json({ error: 'rate_limited' }, 429);

  const body = await req.json().catch(() => ({}));
  const contextType = body?.context_type;
  const contextId = body?.context_id;
  if (!['group', 'trip', 'conversation'].includes(contextType) || typeof contextId !== 'string' || !UUID_RE.test(contextId)) {
    return json({ error: 'context_type and context_id required' }, 400);
  }

  let allowed: boolean;
  let host = false;
  let title = '';
  let conversationIds: string[] | null = null;
  if (contextType === 'group') {
    const { data: m } = await admin
      .from('group_memberships')
      .select('role')
      .eq('group_id', contextId)
      .eq('user_id', userId)
      .maybeSingle();
    allowed = !!m;
    host = m?.role === 'admin' || m?.role === 'moderator';
    if (allowed) {
      const { data: g } = await admin.from('community_groups').select('name').eq('id', contextId).maybeSingle();
      title = g?.name ?? 'Group call';
    }
  } else if (contextType === 'conversation') {
    conversationIds = await canCallInConversation(admin, contextId, userId);
    allowed = conversationIds !== null;
    if (conversationIds) {
      const { data: people } = await admin
        .from('profiles')
        .select('display_name, username')
        .in('user_id', conversationIds);
      title = (people ?? []).map(nameOf).join(' & ') || 'Call';
    }
  } else {
    const access = await tripAccess(admin, contextId, userId);
    allowed = access === 'read' || access === 'edit';
    if (allowed) {
      const { data: t } = await admin.from('trips').select('title, owner_id').eq('id', contextId).maybeSingle();
      title = t?.title ?? 'Trip call';
      host = t?.owner_id === userId;
    }
  }
  // Same answer for "does not exist" and "not a member", so ids cannot be probed.
  if (!allowed) return json({ error: 'not found' }, 404);

  try {
    let { data: room } = await admin
      .from('call_rooms')
      .select('meeting_id')
      .eq('context_type', contextType)
      .eq('context_id', contextId)
      .maybeSingle();
    if (!room) {
      const meeting = await rtk<{ id: string }>('/meetings', { title: title.slice(0, 100) });
      // On a race the first insert wins; re-read so both callers share one meeting.
      await admin
        .from('call_rooms')
        .upsert(
          { context_type: contextType, context_id: contextId, meeting_id: meeting.id },
          { onConflict: 'context_type,context_id', ignoreDuplicates: true },
        );
      ({ data: room } = await admin
        .from('call_rooms')
        .select('meeting_id')
        .eq('context_type', contextType)
        .eq('context_id', contextId)
        .single());
    }
    const meetingId = room!.meeting_id as string;

    const { data: present } = await admin.from('call_participants').select('user_id').eq('meeting_id', meetingId);
    const others = (present ?? []).map((p) => String(p.user_id)).filter((id) => id !== userId);
    if (others.length >= MAX_PARTICIPANTS) return json({ error: 'call_full', max: MAX_PARTICIPANTS }, 409);
    if (contextType !== 'conversation' && (await blockedWithAny(admin, userId, others))) {
      return json({ error: 'not found' }, 404);
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('display_name, username')
      .eq('user_id', userId)
      .maybeSingle();
    const expiresOn = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
    const participant = await rtk<{ token: string; expires_on?: string }>(`/meetings/${meetingId}/participants`, {
      preset_name: host ? 'group_call_host' : 'group_call_participant',
      custom_participant_id: userId,
      name: nameOf(profile),
      token: { expires_on: expiresOn },
    });

    // Ring the other person when a 1:1 call starts (nobody in it yet).
    if (conversationIds && others.length === 0) {
      const calleeId = conversationIds.find((id) => id !== userId)!;
      const callerName = nameOf(profile);
      await admin.from('call_rings').delete().eq('conversation_id', contextId);
      await admin
        .from('call_rings')
        .insert({ conversation_id: contextId, caller_id: userId, callee_id: calleeId, caller_name: callerName });
      await admin.from('runtime_jobs').insert({
        kind: 'invoke_function',
        dedupe_key: `call_ring:${contextId}`,
        priority: 5,
        lease_seconds: 60,
        payload: {
          function: 'push-dispatcher',
          timeout_ms: 20000,
          body: {
            user_id: calleeId,
            title: `${callerName} is calling`,
            body: 'Open the chat to join the video call.',
            url: `/messages?conversation=${contextId}`,
            tag: `call:${contextId}`,
          },
        },
      });
    }

    return json({ token: participant.token, expires_on: participant.expires_on ?? expiresOn, host });
  } catch (err) {
    console.error('[call-join]', err instanceof Error ? err.message : err);
    return json({ error: 'could not start call' }, 502);
  }
});
