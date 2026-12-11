/**
 * travel-inbox — Cloudflare Email Worker.
 *
 * Receives email at `{username}@queer.guide`. The local-part is a Queer Guide
 * username → resolved to a user_id → the message is delivered to the user's
 * mail inbox (`mailbox_emails`, direction='inbound') → the email body is
 * parsed via Workers AI → a `travel_inbox_items` row (status='pending') is
 * inserted → `travel_inbox_post_item` drops a rich itinerary card into the
 * user's "Travel Inbox" conversation, shown natively in /hub/messages.
 *
 * Because the address is guessable, NOTHING auto-commits: every booking lands
 * as 'pending' and the user Approves / Rejects it in the feed.
 *
 * Public role addresses are stored in the admin Email Ingestions inbox without
 * AI extraction. The original MIME is retained in private R2 storage.
 * Unknown/reserved local-parts are
 * dropped silently — we never bounce, to avoid leaking which usernames exist.
 */

import PostalMime from 'postal-mime';
import { callWorkersAi, type AiBinding } from './workersai';
import { bytesToPgHex, encryptBody } from './crypto';
import { SupabaseClient } from './supabase';
import { buildMailboxRow, capText } from './mailbox';
import {
  contentDisposition,
  DAILY_OWNER_BYTES,
  DEFAULT_CAPS,
  planAttachments,
  type InboundAttachment,
} from './attachments';

export interface Env {
  INBOX_DOMAIN: string; // "queer.guide"
  WORKERS_AI_MODEL: string;
  MAILBOX_MAX_RAW_BYTES: string;
  MAILBOX_MAX_BODY_CHARS: string;
  MAILBOX_HOURLY_LIMIT: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  INBOX_ENCRYPTION_KEY: string;
  AI: AiBinding;
  /** Private R2 bucket shared with image-cdn, which serves signed downloads. */
  PRIVATE_IMAGES?: R2Bucket;
}

/**
 * Store the allowed attachments in R2 and return registry names by index.
 * Best effort: a failed file just stays metadata-only.
 */
export async function storeAttachments(
  bucket: R2Bucket,
  sb: SupabaseClient,
  ownerId: string,
  emailId: string,
  attachments: InboundAttachment[],
): Promise<Map<number, string>> {
  const paths = new Map<number, string>();
  if (!attachments.length) return paths;
  let budgetBytes: number;
  try {
    budgetBytes = Math.max(0, DAILY_OWNER_BYTES - (await sb.attachmentBytes24h(ownerId)));
  } catch (err) {
    console.error('attachment budget check failed', err);
    return paths;
  }
  for (const plan of planAttachments(attachments, { ...DEFAULT_CAPS, budgetBytes })) {
    const name = `${ownerId}/${emailId}/${plan.index}`;
    let id: string | null = null;
    try {
      id = await sb.insertAttachment({
        name,
        owner_id: ownerId,
        content_type: plan.contentType,
        size_bytes: plan.bytes.byteLength,
      });
      await bucket.put(`mailbox-attachments/${id}`, plan.bytes, {
        httpMetadata: {
          contentType: plan.contentType,
          contentDisposition: contentDisposition(plan.filename),
        },
      });
      paths.set(plan.index, name);
    } catch (err) {
      console.error('attachment store failed', err);
      if (id) await sb.deleteAttachment(id).catch(() => undefined);
    }
  }
  return paths;
}

/** Delete R2 files whose email was purged or deleted, then their registry rows. */
export async function sweepAttachments(bucket: R2Bucket, sb: SupabaseClient): Promise<number> {
  let removed = 0;
  for (const orphan of await sb.attachmentOrphans(200)) {
    await bucket.delete(`mailbox-attachments/${orphan.id}`);
    await sb.deleteAttachment(orphan.id);
    removed++;
  }
  return removed;
}

// Role mailboxes / impersonation handles that must never be treated as a user
// inbox even if an email somehow reaches this worker. Reserved usernames have
// no profile, so `user_id_for_username` already returns null for them — this is
// belt-and-suspenders plus it skips a needless DB round-trip.
export const PUBLIC_ADMIN_LOCAL_PARTS = [
  'abuse', 'accessibility', 'admin', 'bug', 'bugs', 'contact', 'dmca',
  'feedback', 'hello', 'help', 'info', 'legal', 'partnerships', 'press',
  'privacy', 'safety', 'security', 'submit', 'support', 'tip', 'values',
  'postmaster', 'webmaster',
] as const;

export function publicAdminAddress(address: string, domain: string): string | null {
  const match = address.trim().toLowerCase().match(/^([^@+]+)(?:\+[^@]*)?@([^@]+)$/);
  if (!match || match[2] !== domain.toLowerCase()) return null;
  return (PUBLIC_ADMIN_LOCAL_PARTS as readonly string[]).includes(match[1]!)
    ? `${match[1]}@${domain.toLowerCase()}`
    : null;
}

const RESERVED_LOCAL_PARTS = new Set([
  ...PUBLIC_ADMIN_LOCAL_PARTS,
  'submit', 'tip', 'press', 'bug', 'feedback', 'info', 'hello', 'contact',
  'support', 'admin', 'noreply', 'no-reply', 'postmaster', 'hostmaster',
  'webmaster', 'abuse', 'mail', 'security', 'root', 'system', 'api', 'help',
  'team', 'staff', 'moderator', 'official', 'test',
]);

const ADMIN_TEST_ADDRESS = 'test@queer.guide';

const USERNAME_RE = /^[a-z][a-z0-9._]{1,18}[a-z0-9]$/;

/**
 * Extract the username local-part from a recipient address, or null when the
 * host does not match, the shape is invalid, or it is a reserved mailbox.
 * A `+subaddress` tag is stripped (`tobias+booking@` → `tobias`).
 */
export function extractLocalPart(toAddress: string, domain: string): string | null {
  const at = toAddress.indexOf('@');
  if (at < 0) return null;
  let local = toAddress.slice(0, at).toLowerCase().trim();
  const host = toAddress.slice(at + 1).toLowerCase().trim();
  if (host !== domain.toLowerCase()) return null;
  const plus = local.indexOf('+');
  if (plus >= 0) local = local.slice(0, plus);
  if (!local || RESERVED_LOCAL_PARTS.has(local)) return null;
  if (!USERNAME_RE.test(local)) return null;
  return local;
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export default {
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    if (!env.PRIVATE_IMAGES) return;
    const removed = await sweepAttachments(
      env.PRIVATE_IMAGES,
      new SupabaseClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY),
    );
    if (removed) console.log(`swept ${removed} mail attachments`);
  },

  async email(
    message: {
      to: string;
      from: string;
      raw: ReadableStream<Uint8Array>;
      rawSize?: number;
      setReject?: (reason: string) => void;
    },
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    const adminAddress = publicAdminAddress(message.to, env.INBOX_DOMAIN);
    const isAdminTestMail = message.to.trim().toLowerCase() === ADMIN_TEST_ADDRESS;
    const adminRecipient = adminAddress ?? ADMIN_TEST_ADDRESS;
    const username = extractLocalPart(message.to, env.INBOX_DOMAIN);
    if (!username && !isAdminTestMail && !adminAddress) return; // drop silently

    const maxRaw = Number(env.MAILBOX_MAX_RAW_BYTES || '5242880');
    if (typeof message.rawSize === 'number' && message.rawSize > maxRaw) {
      if (adminAddress) message.setReject?.('Message exceeds 5 MB limit');
      return;
    }

    const sb = new SupabaseClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

    if (isAdminTestMail || adminAddress) {
      const recent = await sb.countRecentTestMail(
        adminRecipient, adminAddress ? message.from : undefined,
      );
      if (recent >= Number(env.MAILBOX_HOURLY_LIMIT || '60')) {
        if (adminAddress) throw new Error('Admin email sender rate limit reached; retry later');
        return;
      }

      const raw = await readStream(message.raw);
      if (raw.byteLength > maxRaw) {
        if (adminAddress) message.setReject?.('Message exceeds 5 MB limit');
        return;
      }

      const mime = await PostalMime.parse(raw);
      const envelopeFrom = message.from.trim();
      // The Message-ID stays stable even when a retry adds new transport headers.
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify([
          adminRecipient, envelopeFrom, mime.messageId || new TextDecoder().decode(raw),
        ])),
      );
      const hex = bytesToPgHex(new Uint8Array(digest)).slice(2, 34);
      const id = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-');
      const rawPath = adminAddress ? `admin-inbound-email/${id}.eml` : null;
      if (rawPath) {
        if (!env.PRIVATE_IMAGES) throw new Error('Private email storage unavailable');
        await env.PRIVATE_IMAGES.put(rawPath, raw, {
          httpMetadata: { contentType: 'message/rfc822' },
        });
      }
      await sb.insertTestMail({
        id,
        to_address: adminRecipient,
        ...(adminAddress ? {
          body_html: mime.html?.replace(/\0/g, '') || null,
          ai_extraction: {
            source: 'public_admin_email',
            reply_to: mime.replyTo?.find((entry) => entry.address)?.address || mime.from?.address || envelopeFrom,
            message_id: mime.messageId || null,
            envelope_to: message.to,
            raw_storage_path: rawPath,
            attachments: mime.attachments.map((attachment) => ({
              filename: attachment.filename, content_type: attachment.mimeType,
              size_bytes: typeof attachment.content === 'string'
                ? new TextEncoder().encode(attachment.content).byteLength
                : attachment.content.byteLength,
            })),
          },
        } : {}),
        from_address: envelopeFrom,
        subject: mime.subject?.trim().replace(/\0/g, '').slice(0, 998) || '(no subject)',
        body_text: capText(
          (mime.text?.trim() || stripHtml(mime.html ?? '')).replace(/\0/g, ''),
          Number(env.MAILBOX_MAX_BODY_CHARS || '262144'),
        ),
      });
      return;
    }
    if (!username) return;

    let userId: string | null;
    try {
      userId = await sb.resolveUsername(username);
    } catch (err) {
      console.error('resolveUsername failed', err);
      return;
    }
    if (!userId) return; // no such user — drop silently

    // The address is guessable, so bound per-user inbound volume.
    try {
      const recent = await sb.countRecentInbound(userId);
      if (recent >= Number(env.MAILBOX_HOURLY_LIMIT || '60')) {
        console.warn(`inbound rate limit hit for ${username}`);
        return;
      }
    } catch (err) {
      console.error('rate-limit check failed', err);
      return;
    }

    const rawBytes = await readStream(message.raw);
    if (rawBytes.byteLength > maxRaw) return;

    let subject = '';
    let text = '';
    let html = '';
    let mime: Awaited<ReturnType<typeof PostalMime.parse>> | null = null;
    try {
      mime = await PostalMime.parse(rawBytes);
      subject = mime.subject ?? '';
      text = mime.text ?? '';
      html = mime.html ?? '';
    } catch (err) {
      console.warn('postal-mime parse failed', err);
    }
    const body = text.trim() || stripHtml(html);

    // Deliver to the user's mail inbox first — the booking pipeline below is
    // best-effort on top of a delivered email, mirroring real mail semantics.
    if (mime) {
      try {
        // Idempotency: SMTP retries redeliver the same Message-ID — skip.
        if (mime.messageId) {
          const existing = await sb
            .findParentByMessageId(userId, [mime.messageId])
            .catch(() => null);
          if (existing) return;
        }
        const emailId = crypto.randomUUID();
        const attachmentPaths = env.PRIVATE_IMAGES
          ? await storeAttachments(
              env.PRIVATE_IMAGES,
              sb,
              userId,
              emailId,
              (mime.attachments ?? []).slice(0, 20),
            )
          : undefined;
        const row = buildMailboxRow(mime, {
          ownerId: userId,
          toAddress: message.to.toLowerCase(),
          envelopeFrom: message.from,
          maxBodyChars: Number(env.MAILBOX_MAX_BODY_CHARS || '262144'),
          nowIso: new Date().toISOString(),
          attachmentPaths,
        });
        // Inherit the parent thread when this replies to a known message.
        let threadId: string | null = null;
        let inReplyToEmailId: string | null = null;
        if (row.references_header?.length) {
          const parent = await sb
            .findParentByMessageId(userId, row.references_header)
            .catch(() => null);
          if (parent) {
            threadId = parent.thread_id ?? parent.id;
            inReplyToEmailId = parent.id;
          }
        }
        await sb.insertMailboxEmail({
          id: emailId,
          ...row,
          thread_id: threadId,
          in_reply_to_email_id: inReplyToEmailId,
        });
      } catch (err) {
        // Mailbox delivery failing must not block the booking pipeline.
        console.error('mailbox delivery failed', err);
      }
    }

    // The mail is delivered at this point — nothing below may throw out of
    // the handler, or Cloudflare answers 421 and the sender redelivers.
    // A broken INBOX_ENCRYPTION_KEY only costs the forensic raw copy; the
    // booking pipeline still runs.
    let encryptedHex: string | null = null;
    try {
      const encrypted = await encryptBody(
        env.INBOX_ENCRYPTION_KEY,
        new TextDecoder().decode(rawBytes),
      );
      encryptedHex = bytesToPgHex(encrypted);
    } catch (err) {
      console.error('encryptBody failed (check INBOX_ENCRYPTION_KEY)', err);
    }

    let parsed;
    let status: 'pending' | 'failed' = 'pending';
    try {
      parsed = await callWorkersAi(env.AI, env.WORKERS_AI_MODEL, {
        subject,
        from: message.from,
        body,
      });
    } catch (err) {
      console.error('workers-ai failed', err);
      status = 'failed';
    }

    // Ordinary mail stops at the mailbox — the travel pipeline only kicks in
    // for booking-shaped parses (or LLM failures, kept for forensic replay).
    if (!isBookingParse(parsed) && status !== 'failed') return;

    let inserted;
    try {
      inserted = await sb.insertItem({
        user_id: userId,
        raw_subject: subject,
        raw_from: message.from,
        raw_body_encrypted: encryptedHex,
        status,
        parsed,
      });
    } catch (err) {
      console.error('insert failed', err);
      return;
    }

    // Surface the card in the user's Travel Inbox thread. Never auto-slot —
    // approval is required. No card for failed parses — the mail itself is
    // already in the inbox.
    if (status === 'failed') return;
    try {
      await sb.postItem(inserted.id);
    } catch (err) {
      console.error('postItem failed', err);
    }
  },
};

/** Booking-shaped: a personal reservation type with plausible confidence. */
export function isBookingParse(
  parsed: { type: string; confidence: number } | undefined,
): boolean {
  if (!parsed) return false;
  if (parsed.type === 'unknown' || parsed.type === 'event' || parsed.type === 'venue') return false;
  return parsed.confidence >= 0.5;
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
