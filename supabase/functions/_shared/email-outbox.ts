import { readEmailGatewayReceipt } from "./email-gateway-receipt.ts";
import { sendMarketing } from "./email-marketing.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.50.5";
import {
  type EmailBranding,
  getEmailBranding,
  MESSAGE_CLASSES,
  toPlainText,
  wrapHtml,
} from "./branding.ts";
export interface OutboxRow {
  id: string;
  lease_id: string;
  status: string;
  category?: string;
  payload: Record<string, unknown>;
  provider_id: string | null;
  last_error: string | null;
}
const str = (v: unknown, max: number) =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined;
const httpsUrl = (v: unknown) =>
  typeof v === "string" && /^https:\/\/[^\s"'<>]{1,500}$/.test(v)
    ? v
    : undefined;

/**
 * Emails built in SQL (claim invitations, claim status) carry only their body
 * and set `payload.wrap`; the branded shell is applied here, at send time, so
 * the shell has one implementation. Payloads without `wrap` pass unchanged.
 */
export function renderOutboxPayload(
  payload: Record<string, unknown>,
  branding: EmailBranding,
): Record<string, unknown> {
  const { wrap, ...rest } = payload;
  if (!wrap || typeof wrap !== "object" || typeof rest.html !== "string") {
    return rest;
  }
  const w = wrap as Record<string, unknown>;
  const label = str(
    (w.action as Record<string, unknown> | undefined)?.label,
    80,
  );
  const url = httpsUrl((w.action as Record<string, unknown> | undefined)?.url);
  const opts = {
    messageClass:
      typeof w.message_class === "string" && w.message_class in MESSAGE_CLASSES
        ? w.message_class as keyof typeof MESSAGE_CLASSES
        : "account" as const,
    subject: str(w.heading, 120),
    reason: str(w.reason, 400),
    action: label && url ? { label, url } : undefined,
  };
  return {
    ...rest,
    html: wrapHtml(rest.html, branding, opts),
    text: toPlainText(rest.html, opts),
  };
}

export async function dispatchEmail(
  db: SupabaseClient,
  row: OutboxRow,
): Promise<void> {
  if (row.category === "marketing") {
    const authorized = await db.rpc("email_campaign_dispatch_authorize", {
      p_id: row.id,
      p_lease: row.lease_id,
    });
    if (authorized.error) {
      throw new Error("Could not validate campaign eligibility");
    }
    if (authorized.data !== true) return;
    const key = Deno.env.get("RESEND_API_KEY")?.trim();
    const receipt = key ? await sendMarketing(row.id, row.payload, key) : {
      status: "queued",
      id: null,
      error: "resend_not_configured",
      retryAfter: null,
    };
    const finished = await db.rpc("email_finish", {
      p_id: row.id,
      p_lease: row.lease_id,
      p_status: receipt.status,
      p_provider_id: receipt.id,
      p_error: receipt.error,
      p_retry_after: receipt.retryAfter,
    });
    if (finished.error) {
      throw new Error("Campaign receipt could not be persisted");
    }
    if (!finished.data) {
      const observed = await db.from("email_outbox").select("provider_id").eq(
        "id",
        row.id,
      ).maybeSingle();
      if (
        observed.error || !observed.data?.provider_id?.startsWith("resend:") ||
        (receipt.id && observed.data.provider_id !== receipt.id)
      ) throw new Error("Campaign receipt could not be persisted");
    }
    return;
  }
  const url = Deno.env.get("EMAIL_GATEWAY_URL");
  const secret = Deno.env.get("EMAIL_GATEWAY_SECRET");
  if (!url || !secret) {
    throw new Error("Cloudflare email delivery not configured");
  }
  // Claims may predate an account erasure or cancellation. Re-read the lease
  // immediately before crossing the provider boundary; never trust its payload alone.
  const authorized = await db.rpc("email_dispatch_authorize", {
    p_id: row.id,
    p_lease: row.lease_id,
  });
  if (authorized.error) {
    throw new Error("Could not validate email delivery eligibility");
  }
  if (authorized.data !== true) return;
  // Transport failure can be retried using the SAME immutable Worker identity.
  // The Durable Object remembers acceptance and holds ambiguous submissions.
  let retryAfter: number | null = null;
  let status = "queued",
    id: string | null = null,
    error = "gateway_unavailable";
  try {
    const endpoint = new URL("/send", url);
    if (endpoint.protocol !== "https:") {
      throw new Error("HTTPS gateway required");
    }
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(row.payload.wrap
          ? renderOutboxPayload(row.payload, await getEmailBranding())
          : row.payload),
        id: row.id,
      }),
    });
    if (response.ok) {
      const receipt = await readEmailGatewayReceipt(response);
      if (
        typeof receipt.retryAfterSeconds === "number" &&
        Number.isFinite(receipt.retryAfterSeconds)
      ) {
        retryAfter = Math.min(
          86400,
          Math.max(0, Math.ceil(receipt.retryAfterSeconds)),
        );
      }
      if (
        receipt.status === "accepted" && typeof receipt.id === "string" &&
        receipt.id.length > 0 && receipt.id.length <= 250
      ) {
        status = "accepted";
        id = receipt.id;
        error = "";
      } else if (
        ["retry", "failed", "uncertain", "suppressed"].includes(
          String(receipt.status),
        )
      ) {
        status = receipt.status === "retry" ? "queued" : String(receipt.status);
        error = String(receipt.error ?? "delivery_failed").slice(0, 500);
      } else {
        status = "uncertain";
        error = "invalid_gateway_receipt";
      }
    } else {
      error = `gateway_http_${response.status}`;
      status = response.status === 429 || response.status >= 500
        ? "queued"
        : "failed";
      await response.body?.cancel();
    }
  } catch { /* Replay resolves against the persisted Worker identity. */ }
  const finished = await db.rpc("email_finish", {
    p_id: row.id,
    p_lease: row.lease_id,
    p_status: status,
    p_provider_id: id,
    p_error: error || null,
    p_retry_after: retryAfter,
  });
  if (finished.error || !finished.data) {
    throw new Error("Email receipt could not be persisted");
  }
}
