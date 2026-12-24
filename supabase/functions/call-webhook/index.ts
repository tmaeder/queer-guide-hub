/**
 * call-webhook — Cloudflare RealtimeKit events → live call state.
 *
 * Registered as a RealtimeKit webhook for meeting.started, meeting.ended,
 * meeting.participantJoined and meeting.participantLeft. Every request is
 * verified against RealtimeKit's public key (rtk-signature, RSA-SHA256 over
 * the raw body); unsigned or wrongly signed requests change nothing.
 *
 * - participantJoined / participantLeft keep call_participants current
 *   (customParticipantId is our user id, set by call-join).
 * - started stamps call_rooms.session_started_at.
 * - ended clears the room and, for a 1:1 conversation, posts a
 *   "Call ended · N min" system line into that chat and removes any ring.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PUBLIC_KEY_URL = 'https://api.realtime.cloudflare.com/.well-known/webhooks.json';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedKey: CryptoKey | null = null;

async function publicKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const res = await fetch(PUBLIC_KEY_URL);
  if (!res.ok) throw new Error(`public key ${res.status}`);
  const { data } = await res.json();
  const der = String(data.publicKey)
    .replace(/\\n/g, '')
    .replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  cachedKey = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(der), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return cachedKey;
}

interface RtkEvent {
  event: string;
  meeting?: { id?: string; startedAt?: string; endedAt?: string };
  participant?: { customParticipantId?: string; joinedAt?: string };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const signature = req.headers.get('rtk-signature');
  if (!signature) return new Response('missing signature', { status: 400 });
  const raw = await req.arrayBuffer();

  let valid: boolean;
  try {
    valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      await publicKey(),
      Uint8Array.from(atob(signature), (c) => c.charCodeAt(0)),
      raw,
    );
  } catch (err) {
    console.error('[call-webhook] verify', err instanceof Error ? err.message : err);
    return new Response('cannot verify', { status: 503 });
  }
  if (!valid) return new Response('invalid signature', { status: 401 });

  const evt = JSON.parse(new TextDecoder().decode(raw)) as RtkEvent;
  const meetingId = evt.meeting?.id;
  if (!meetingId) return new Response(null, { status: 204 });
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const userId = evt.participant?.customParticipantId;

  switch (evt.event) {
    case 'meeting.participantJoined':
      if (userId && UUID_RE.test(userId)) {
        await admin
          .from('call_participants')
          .upsert(
            { meeting_id: meetingId, user_id: userId, joined_at: evt.participant?.joinedAt ?? new Date().toISOString() },
            { onConflict: 'meeting_id,user_id' },
          );
      }
      break;
    case 'meeting.participantLeft':
      if (userId) await admin.from('call_participants').delete().eq('meeting_id', meetingId).eq('user_id', userId);
      break;
    case 'meeting.started':
      await admin
        .from('call_rooms')
        .update({ session_started_at: evt.meeting?.startedAt ?? new Date().toISOString() })
        .eq('meeting_id', meetingId);
      break;
    case 'meeting.ended': {
      await admin.from('call_participants').delete().eq('meeting_id', meetingId);
      const { data: room } = await admin
        .from('call_rooms')
        .select('context_type, context_id, session_started_at')
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!room) break;
      await admin.from('call_rooms').update({ session_started_at: null }).eq('meeting_id', meetingId);
      if (room.context_type !== 'conversation') break;

      await admin.from('call_rings').delete().eq('conversation_id', room.context_id);
      const startedAt = evt.meeting?.startedAt ?? room.session_started_at;
      const endedAt = evt.meeting?.endedAt ?? new Date().toISOString();
      const seconds = startedAt ? Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000)) : null;
      // A system line needs a sender; the conversation's first participant is used.
      // System messages are never pushed (notify_on_direct_message skips them).
      const { data: sender } = await admin
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', room.context_id)
        .order('joined_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (sender) {
        await admin.from('messages').insert({
          conversation_id: room.context_id,
          sender_id: sender.user_id,
          content: 'Video call ended',
          message_type: 'system',
          metadata: { kind: 'call_ended', seconds },
        });
      }
      break;
    }
  }
  return new Response(null, { status: 204 });
});
