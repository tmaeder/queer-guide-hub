import { renderEmailTemplate } from "./email-render.ts";

export const UNSUBSCRIBE_MARKER =
  "https://queer.guide/__crm_unsubscribe_placeholder__";

export function marketingSender(): string | null {
  const value = Deno.env.get("MARKETING_EMAIL_FROM") ??
    "newsletter@queer.guide";
  return /^[a-z0-9._+-]+@(?:[a-z0-9-]+\.)*queer\.guide$/i.test(value) &&
      Deno.env.get("RESEND_API_KEY")?.trim()
    ? value
    : null;
}

type CampaignVersion = Parameters<typeof renderEmailTemplate>[0] & {
  name: string;
};

export function renderCampaign(
  version: CampaignVersion,
  blocks: Array<{ html: string; text: string }> = [],
) {
  const rendered = renderEmailTemplate(version, {
    campaign_name: version.name,
    site_url: "https://queer.guide",
    unsubscribe_url: "https://queer.guide/email-updates",
  });
  const footer =
    `<p><a href="${UNSUBSCRIBE_MARKER}">Unsubscribe from Queer Guide email updates</a></p>`;
  const html = blocks.map((block) => block.html).join("\n") +
    footer;
  const text = blocks.map((block) => block.text).join("\n\n") +
    (rendered.text.includes(UNSUBSCRIBE_MARKER)
      ? ""
      : `\n\nUnsubscribe: ${UNSUBSCRIBE_MARKER}`);
  return {
    subject: rendered.subject,
    html: /<\/body>/i.test(rendered.html)
      ? rendered.html.replace(/<\/body>/i, (end) => html + end)
      : rendered.html + html,
    text: rendered.text + (blocks.length ? "\n\n" : "") + text,
  };
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const lifecycle = {
  "email.delivered": "delivered",
  "email.delivery_delayed": "deferred",
  "email.bounced": "bounced",
  "email.failed": "failed",
  "email.suppressed": "rejected",
  "email.complained": "complained",
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseMarketingEvent(value: unknown, deliveryId: string) {
  if (
    !isRecord(value) || !isRecord(value.data) ||
    typeof value.type !== "string" || !Object.hasOwn(lifecycle, value.type) ||
    typeof value.created_at !== "string" ||
    !Number.isFinite(Date.parse(value.created_at)) ||
    deliveryId.length > 100
  ) return null;
  const { email_id, to, tags, bounce } = value.data;
  if (
    typeof email_id !== "string" || !uuid.test(email_id) ||
    !Array.isArray(to) || to.length !== 1 || typeof to[0] !== "string" ||
    to[0].length > 254 ||
    !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(to[0])
  ) return null;
  const tag = isRecord(tags)
    ? tags.crm_outbox
    : Array.isArray(tags)
    ? tags.find((entry) => isRecord(entry) && entry.name === "crm_outbox")
      ?.value
    : undefined;
  return {
    p_outbox: typeof tag === "string" && uuid.test(tag) ? tag : null,
    p_event: deliveryId,
    p_provider: email_id,
    p_recipient: to[0].toLowerCase(),
    p_kind: lifecycle[value.type as keyof typeof lifecycle],
    p_at: value.created_at,
    p_hard_bounce: isRecord(bounce) &&
      ["permanent", "hard"].includes(String(bounce.type).toLowerCase()),
    p_suppression: value.type === "email.suppressed",
  };
}

type MarketingReceipt = {
  status: "accepted" | "queued" | "failed" | "uncertain";
  id: string | null;
  error: string | null;
  retryAfter: number | null;
};

export async function sendMarketing(
  id: string,
  payload: Record<string, unknown>,
  key: string,
  request: (url: string, init: {
    method: "POST";
    headers: Record<string, string>;
    redirect: "error";
    signal: AbortSignal;
    body: string;
  }) => Promise<Response> = fetch,
): Promise<MarketingReceipt> {
  try {
    const { from, to, subject, html, text, headers } = payload;
    const response = await request("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `crm-campaign/${id}`,
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        text,
        headers,
        tags: [{ name: "crm_outbox", value: id }],
      }),
    });
    const data = await response.json().catch(() => null);
    if (response.ok) {
      return typeof data?.id === "string" && uuid.test(data.id)
        ? {
          status: "accepted",
          id: `resend:${data.id}`,
          error: null,
          retryAfter: null,
        }
        : {
          status: "uncertain",
          id: null,
          error: "resend_invalid_receipt",
          retryAfter: null,
        };
    }
    const wait = Number(response.headers.get("retry-after"));
    const concurrent = response.status === 409 &&
      data?.name === "concurrent_idempotent_requests";
    return {
      status: response.status === 429 || response.status >= 500 || concurrent
        ? "queued"
        : "failed",
      id: null,
      error: `resend_http_${response.status}`,
      retryAfter: response.status === 429 && Number.isFinite(wait) && wait > 0
        ? Math.ceil(wait)
        : null,
    };
  } catch {
    return {
      status: "queued",
      id: null,
      error: "resend_unavailable",
      retryAfter: null,
    };
  }
}
