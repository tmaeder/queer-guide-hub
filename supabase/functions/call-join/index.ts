/**
 * call-join — issue a Cloudflare RealtimeKit token for a group or trip call.
 *
 * Input (POST JSON): { context_type: 'group' | 'trip' | 'conversation', context_id: uuid }
 * Output: { token: string, expires_on: string }
 *
 * Only members may join: a group_memberships row, or an accepted trip member
 * (tripAccess 'read' | 'edit'; a public trip does not let strangers into the
 * call), or a participant in a direct or match conversation when neither
 * side has blocked the other. Each group, trip or conversation has one
 * persistent meeting (table call_rooms).
 * Everyone joins with the `group_call_participant` preset, which cannot
 * record or livestream, and the token expires after 4 hours.
 */

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';
import { getCorsHeaders } from '../_shared/supabase-client.ts';
import { tripAccess } from '../_shared/trip-access.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CF_ACCOUNT_ID = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '';
const CF_API_TOKEN = Deno.env.get('REALTIMEKIT_API_TOKEN') ?? Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '';
const RTK_APP_ID = Deno.env.get('REALTIMEKIT_APP_ID') ?? '';
const PRESET = 'group_call_participant';
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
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

// 1:1 calls only: a direct or dating-match conversation the caller is in,
// with no block in either direction (user_relationships 'block').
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
  const { count } = await admin
    .from('user_relationships')
    .select('id', { count: 'exact', head: true })
    .eq('relationship_type', 'block')
    .or(
      `and(user_id.eq.${userId},target_user_id.eq.${otherId}),and(user_id.eq.${otherId},target_user_id.eq.${userId})`,
    );
  return count === 0 ? ids : null;
}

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

  const body = await req.json().catch(() => ({}));
  const contextType = body?.context_type;
  const contextId = body?.context_id;
  if (!['group', 'trip', 'conversation'].includes(contextType) || typeof contextId !== 'string' || !UUID_RE.test(contextId)) {
    return json({ error: 'context_type and context_id required' }, 400);
  }

  let allowed: boolean;
  let title = '';
  if (contextType === 'group') {
    const { data: m } = await admin
      .from('group_memberships')
      .select('group_id')
      .eq('group_id', contextId)
      .eq('user_id', userId)
      .maybeSingle();
    allowed = !!m;
    if (allowed) {
      const { data: g } = await admin.from('community_groups').select('name').eq('id', contextId).maybeSingle();
      title = g?.name ?? 'Group call';
    }
  } else if (contextType === 'conversation') {
    const ids = await canCallInConversation(admin, contextId, userId);
    allowed = ids !== null;
    if (ids) {
      const { data: people } = await admin
        .from('profiles')
        .select('display_name, username')
        .in('user_id', ids);
      title = (people ?? []).map((p) => p.display_name || p.username).filter(Boolean).join(' & ') || 'Call';
    }
  } else {
    const access = await tripAccess(admin, contextId, userId);
    allowed = access === 'read' || access === 'edit';
    if (allowed) {
      const { data: t } = await admin.from('trips').select('title').eq('id', contextId).maybeSingle();
      title = t?.title ?? 'Trip call';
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

    const { data: profile } = await admin
      .from('profiles')
      .select('display_name, username')
      .eq('user_id', userId)
      .maybeSingle();
    const expiresOn = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
    const participant = await rtk<{ token: string; expires_on?: string }>(
      `/meetings/${room!.meeting_id}/participants`,
      {
        preset_name: PRESET,
        custom_participant_id: userId,
        name: profile?.display_name || profile?.username || 'Member',
        token: { expires_on: expiresOn },
      },
    );
    return json({ token: participant.token, expires_on: participant.expires_on ?? expiresOn });
  } catch (err) {
    console.error('[call-join]', err instanceof Error ? err.message : err);
    return json({ error: 'could not start call' }, 502);
  }
});
