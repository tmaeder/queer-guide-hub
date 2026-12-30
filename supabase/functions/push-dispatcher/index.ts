/**
 * push-dispatcher — fan out Web Push notifications to a user's devices.
 *
 * Two modes, selected by the caller (pg_cron jobs in
 * 20260418010000_push_subscriptions.sql):
 *   * `{ kind: "realtime" }` — dispatch DMs and reservations starting in 25–35 min.
 *   * `{ kind: "next_item" }` — dispatch only upcoming reservations (legacy/manual).
 *   * `{ kind: "doc_expiry" }` — iterate trip_documents with 30/7 days left.
 *   * `{ kind: "sos", alert_id }` — everyone an SOS was sent to.
 *   * `{ user_id, title, body, url, tag }` — direct test invocation.
 *
 * Stale-endpoint handling: a 404 or 410 response from the push service
 * means the subscription is dead (user cleared site data, rotated keys,
 * uninstalled the PWA). We delete the row instead of retrying.
 *
 * VAPID keys come from function secrets:
 *   VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT
 * Generate once with `npx web-push generate-vapid-keys` and configure
 * via Project Settings → Edge Functions → Secrets. Set VAPID_SUBJECT to
 * a mailto: URL you control (e.g. mailto:alerts@queer.guide).
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5';
import * as webpush from 'https://esm.sh/web-push@3.6.7';
import { getCorsHeaders, requireInternalOrAdmin } from '../_shared/supabase-client.ts';
import { apnsConfigFromEnv, sendApns } from '../_shared/apns.ts';
import { discreetPush, isDiscreet } from '../_shared/discreet.ts';
import { SOS_NATIVE_TEXT, SOS_PUSH_MAX_AGE_MS, sosPushPayload } from '../_shared/sos-push.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC')!;
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:alerts@queer.guide';

const corsFor = (req: Request) => ({
  ...getCorsHeaders(req),
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
});

interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  /** Per-language title and body, chosen by the service worker. */
  text?: Record<string, { title: string; body: string }>;
  /** Deliver at once and keep it on screen until it is dismissed. */
  urgent?: boolean;
}

interface Subscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

const APNS = apnsConfigFromEnv((k) => Deno.env.get(k));

/**
 * Native iOS delivery. The lock screen is visible to anyone holding the phone,
 * so the alert text is neutral: no sender name, no message preview, no venue
 * name. The real destination rides in `url` and opens on tap.
 */
async function sendToIos(userId: string, payload: PushPayload, discreet: boolean): Promise<void> {
  if (!APNS) return;
  const { data: rows, error } = await admin
    .from('user_push_tokens')
    .select('id, token')
    .eq('user_id', userId)
    .eq('platform', 'ios');
  if (error) throw error;
  const alert = payload.tag?.startsWith('dm:')
    ? { title: 'New message', body: 'Open the app to read it.' }
    : payload.tag?.startsWith('call:')
      ? { title: 'Incoming call', body: 'Open the app to answer.' }
      : payload.tag?.startsWith('sos:')
        ? discreet
          ? { title: payload.title, body: payload.body }
          : SOS_NATIVE_TEXT
      : { title: 'Reminder', body: 'Open the app to see it.' };
  await Promise.all(
    (rows ?? []).map(async (row: { id: string; token: string }) => {
      const result = await sendApns(APNS, row.token, alert, { url: payload.url }).catch(
        () => 'failed' as const,
      );
      if (result === 'dead') await admin.from('user_push_tokens').delete().eq('id', row.id);
    }),
  );
}

async function sendToUser(userId: string, rawPayload: PushPayload): Promise<void> {
  // Discreet members get "New notification" for every type; see _shared/discreet.ts.
  const discreet = await isDiscreet(admin, userId);
  const payload = discreet ? discreetPush(rawPayload) : rawPayload;
  await sendToIos(userId, payload, discreet).catch((err) => console.error('ios push failed', err));
  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (error) throw error;

  await Promise.all(
    (subs ?? []).map(async (sub: Subscription) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          payload.urgent ? { urgency: 'high', TTL: SOS_PUSH_MAX_AGE_MS / 1000 } : undefined,
        );
        await admin
          .from('push_subscriptions')
          .update({ last_success_at: new Date().toISOString() })
          .eq('id', sub.id);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
        } else {
          console.error('push failed', sub.id, err);
        }
      }
    }),
  );
}

async function markSent(userId: string, kind: string, refId: string): Promise<void> {
  // Insert is a no-op if the (user, kind, ref, day) row already exists.
  await admin
    .from('push_sent')
    .insert({
      user_id: userId,
      kind,
      ref_id: refId,
      day_bucket: new Date().toISOString().slice(0, 10),
    })
    .select()
    .maybeSingle();
}

async function handleNextItem(): Promise<number> {
  const { data, error } = await admin.rpc('push_next_item_candidates');
  if (error) throw error;
  let sent = 0;
  for (const row of (data ?? []) as Array<{
    reservation_id: string;
    user_id: string;
    trip_id: string | null;
    title: string;
    start_at: string;
  }>) {
    const when = new Date(row.start_at);
    const hh = when.getHours().toString().padStart(2, '0');
    const mm = when.getMinutes().toString().padStart(2, '0');
    await sendToUser(row.user_id, {
      title: row.title,
      body: `Starts at ${hh}:${mm}`,
      url: row.trip_id ? `/trips/${row.trip_id}/today` : '/trips',
      tag: `next-item:${row.reservation_id}`,
    });
    await markSent(row.user_id, 'next_item', row.reservation_id);
    sent += 1;
  }
  return sent;
}

async function handleDocExpiry(): Promise<number> {
  const { data, error } = await admin.rpc('push_doc_expiry_candidates');
  if (error) throw error;
  let sent = 0;
  for (const row of (data ?? []) as Array<{
    document_id: string;
    user_id: string;
    doc_type: string;
    title: string;
    days_out: number;
    expiry_date: string;
  }>) {
    await sendToUser(row.user_id, {
      title: `${row.title} expires in ${row.days_out} days`,
      body: `${row.doc_type.replace('_', ' ')} · ${row.expiry_date}`,
      url: '/trips',
      tag: `doc-expiry:${row.document_id}`,
    });
    await markSent(row.user_id, 'doc_expiry', row.document_id);
    sent += 1;
  }
  return sent;
}

// A new message wakes one runtime job (dedupe key `dm_push`); a message that
// arrives while that job runs cannot enqueue another, so claim again until the
// queue is empty. The push_realtime cron sweeps whatever lands after the last claim.
const DM_CLAIM_ROUNDS = 5;

async function handleDm(): Promise<number> {
  let sent = 0;
  for (let round = 0; round < DM_CLAIM_ROUNDS; round++) {
    const { data, error } = await admin.rpc('claim_dm_push_batch');
    if (error) throw error;
    const rows = (data ?? []) as Array<{
      recipient_id: string;
      conversation_id: string;
      sender_name: string | null;
      preview: string | null;
    }>;
    if (rows.length === 0) break;
    for (const row of rows) {
      await sendToUser(row.recipient_id, {
        title: row.sender_name ?? 'New message',
        body: row.preview ?? '',
        url: `/messages?conversation=${row.conversation_id}`,
        tag: `dm:${row.conversation_id}`,
      });
      await markSent(row.recipient_id, 'dm', row.conversation_id);
      sent += 1;
    }
  }
  return sent;
}

// Not subject to do-not-disturb or the message-push switch: both are about
// everyday messages. Throws on a database error so the job runner tries again.
async function handleSos(alertId: string): Promise<number> {
  const { data: alert, error: alertError } = await admin
    .from('sos_alerts')
    .select('created_at')
    .eq('id', alertId)
    .maybeSingle();
  if (alertError) throw alertError;
  if (!alert || Date.now() - Date.parse(alert.created_at) > SOS_PUSH_MAX_AGE_MS) return 0;
  const { data, error } = await admin
    .from('sos_alert_recipients')
    .select('user_id')
    .eq('alert_id', alertId);
  if (error) throw error;
  const outcomes = await Promise.allSettled(
    (data ?? []).map((r: { user_id: string }) => sendToUser(r.user_id, sosPushPayload(alertId))),
  );
  const failed = outcomes.filter((o) => o.status === 'rejected');
  if (failed.length) throw new Error(`sos push failed for ${failed.length} recipient(s)`);
  return outcomes.length;
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  // The VAPID public key is public by design; the browser needs it to subscribe.
  // Served here so the frontend build does not depend on a copied env var.
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ publicKey: VAPID_PUBLIC }), {
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    });
  }
  if (req.method !== 'POST') {
    return new Response('method not allowed', { status: 405, headers: cors });
  }

  const _auth = await requireInternalOrAdmin(req, createClient(SUPABASE_URL, SERVICE_ROLE_KEY));
  if (_auth instanceof Response) return _auth;

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    /* fall through */
  }

  try {
    const kind = body.kind as string | undefined;
    if (kind === 'realtime') {
      if (body.dry_run === true) {
        return new Response(JSON.stringify({ ok: true, dry_run: true, kinds: ['dm', 'next_item'] }), {
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      const outcomes = await Promise.allSettled([handleDm(), handleNextItem()]);
      const failures = outcomes.filter((r) => r.status === 'rejected');
      const sent = outcomes.reduce((n, r) => n + (r.status === 'fulfilled' ? r.value : 0), 0);
      return new Response(JSON.stringify({ ok: failures.length === 0, sent,
        error: failures.length ? 'Realtime notification dispatch failed' : undefined }), {
        status: failures.length ? 500 : 200,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (kind === 'next_item') {
      const sent = await handleNextItem();
      return new Response(JSON.stringify({ ok: true, sent }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (kind === 'doc_expiry') {
      const sent = await handleDocExpiry();
      return new Response(JSON.stringify({ ok: true, sent }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (kind === 'dm') {
      const sent = await handleDm();
      return new Response(JSON.stringify({ ok: true, sent }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (kind === 'realtime') {
      // Keep the two queues failure-isolated: one broken source must not prevent
      // the other from dispatching during the same consolidated cron tick.
      const [dm, nextItem] = await Promise.allSettled([handleDm(), handleNextItem()]);
      const result = {
        dm: dm.status === 'fulfilled' ? { ok: true, sent: dm.value } : { ok: false },
        next_item:
          nextItem.status === 'fulfilled'
            ? { ok: true, sent: nextItem.value }
            : { ok: false },
      };
      if (dm.status === 'rejected') console.error('dm dispatch failed', dm.reason);
      if (nextItem.status === 'rejected') console.error('next-item dispatch failed', nextItem.reason);
      return new Response(
        JSON.stringify({ ok: dm.status === 'fulfilled' && nextItem.status === 'fulfilled', ...result }),
        {
          status: dm.status === 'rejected' && nextItem.status === 'rejected' ? 500 : 200,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      );
    }

    if (kind === 'sos') {
      const alertId = body.alert_id;
      if (typeof alertId !== 'string' || !alertId) {
        return new Response(JSON.stringify({ error: 'alert_id required' }), {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      const sent = await handleSos(alertId);
      return new Response(JSON.stringify({ ok: true, sent }), {
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // Direct test invocation: { user_id, title, body, url, tag }
    const userId = body.user_id as string | undefined;
    const title = body.title as string | undefined;
    if (!userId || !title) {
      return new Response(JSON.stringify({ error: 'user_id + title required' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    await sendToUser(userId, {
      title,
      body: (body.body as string) ?? '',
      url: (body.url as string) ?? '/',
      tag: body.tag as string | undefined,
    });
    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('dispatcher error', err);
    return new Response(JSON.stringify({ error: 'internal server error' }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }
});
