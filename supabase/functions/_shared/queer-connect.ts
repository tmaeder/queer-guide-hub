import { decodeHtmlEntities } from "./news-quality/sanitize.ts";

export const QC_KINDS = ["listings", "venues", "organizers", "events"] as const;
export type QcKind = typeof QC_KINDS[number];
export type QcRaw = Record<string, unknown>;
export const QC_BLOCKED_HOSTS = new Set([
  "comingouthappy.com",
  "shehethey.co.uk",
  "luckyskivvies.com",
  "duds-odds-n-ends.com",
  "feelgooddressbetter.com",
  "jestomdotcom.com",
]);
const prefix: Record<QcKind, string> = {
  listings: "listing",
  venues: "venue",
  organizers: "organizer",
  events: "event",
};

export function qcText(value: unknown): string {
  return decodeHtmlEntities(String(value ?? "")).replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,
    " ",
  ).replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n/g, "\n\n").trim();
}
export function qcUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let v = value.trim();
  if (v.startsWith("//")) v = "https:" + v;
  else if (
    !/^[a-z][a-z0-9+.-]*:/i.test(v) &&
    /^[^\s/@]+\.[^\s/@]+(?:[/?#].*)?$/.test(v)
  ) v = "https://" + v;
  try {
    const u = new URL(v);
    return ["http:", "https:"].includes(u.protocol) && !u.username &&
        !u.password &&
        !QC_BLOCKED_HOSTS.has(u.hostname.toLowerCase().replace(/^www\./, ""))
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function qcEndpoint(
  kind: QcKind,
  page: number,
  queryRoute = false,
): string {
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error("Invalid source page");
  }
  const paths: Record<QcKind, string> = {
    listings: "directorist/v1/listings",
    venues: "tribe/events/v1/venues",
    organizers: "tribe/events/v1/organizers",
    events: "tribe/events/v1/events",
  };
  const u = queryRoute
    ? new URL("https://queer-connect.com/")
    : new URL(paths[kind], "https://queer-connect.com/wp-json/");
  if (queryRoute) u.searchParams.set("rest_route", "/" + paths[kind]);
  if (kind === "listings") {
    u.searchParams.set("orderby", "id");
    u.searchParams.set("order", "asc");
  }
  if (kind === "events") {
    u.searchParams.set("start_date", "1900-01-01");
    u.searchParams.set("end_date", "2100-01-01");
  }
  u.searchParams.set("per_page", kind === "listings" ? "100" : "50");
  u.searchParams.set("page", String(page));
  return u.href;
}
export function qcPage(
  kind: QcKind,
  data: unknown,
  headers: Headers,
): { records: QcRaw[]; total: number; pages: number } {
  const envelope = data && typeof data === "object" ? data as QcRaw : {};
  const records = kind === "listings" ? data : envelope[kind];
  const total = Number(headers.get("x-wp-total") ?? envelope.total);
  const pages = Number(headers.get("x-wp-totalpages") ?? envelope.total_pages);
  if (
    !Array.isArray(records) || !Number.isSafeInteger(total) || total < 0 ||
    !Number.isSafeInteger(pages) || pages < 0 ||
    records.length > (kind === "listings" ? 100 : 50) ||
    (total > 0 && (pages < 1 || records.length === 0))
  ) throw new Error("Invalid or incomplete Queer Connect pagination");
  if (
    records.some((r) =>
      !r || typeof r !== "object" || !Number.isSafeInteger(Number(r.id)) ||
      Number(r.id) <= 0
    )
  ) throw new Error("Invalid source identity");
  if (new Set(records.map((r) => String(r.id))).size !== records.length) {
    throw new Error("Duplicate source identities in page");
  }
  return { records, total, pages: Math.max(1, pages) };
}
const object = (v: unknown): QcRaw =>
  v && typeof v === "object" && !Array.isArray(v) ? v as QcRaw : {};
const list = (v: unknown): QcRaw[] => Array.isArray(v) ? v.map(object) : [];
function utc(value: unknown): string | null {
  const raw = String(value ?? "");
  if (!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d$/.test(raw)) return null;
  const t = Date.parse(raw.replace(" ", "T") + "Z");
  return Number.isFinite(t) &&
      new Date(t).toISOString().slice(0, 19) === raw.replace(" ", "T")
    ? new Date(t).toISOString()
    : null;
}
export function normalizeQc(kind: QcKind, raw: QcRaw): QcRaw {
  const sourceId = `${prefix[kind]}:${raw.id}`;
  const venue = kind === "events" ? object(raw.venue) : raw;
  const name = qcText(
    kind === "events" ? raw.title : raw.name ?? raw.venue ?? raw.organizer,
  );
  const address = qcText(venue.address);
  const categories = list(raw.categories).map((c) => qcText(c.name));
  const website = qcUrl(raw.website);
  const description = qcText(raw.description);
  const street = !raw.map_hidden &&
    /\d|strasse|straße|street|road|avenue|boulevard|lane|rue|via|soi/i.test(
      address,
    );
  const entityType = kind === "events"
    ? "event"
    : kind === "venues"
    ? "venue"
    : kind === "listings" && Number(raw.directory) === 104
    ? "personality"
    : kind === "listings" && street
    ? "venue"
    : "organization";
  const referenceKind =
    kind === "venues" && /^(virtual|online|zoom)(\b|$)/i.test(name)
      ? "virtual"
      : kind === "venues" &&
          /\b(location|venue)\s*(tba|to be announced)\b/i.test(name)
      ? "location_tba"
      : kind === "venues" && !address
      ? "geographic_or_unconfirmed"
      : null;
  const images = kind === "events"
    ? [qcUrl(object(raw.image).url)].filter(Boolean)
    : list(raw.images).map((i) => qcUrl(i.src)).filter(Boolean);
  const errors: string[] = name ? [] : ["missing_name"];
  const start = kind === "events" ? utc(raw.utc_start_date) : null;
  const end = kind === "events" ? utc(raw.utc_end_date) : null;
  const timezone = kind === "events" ? qcText(raw.timezone) : null;
  if (kind === "events") {
    if (!start || !end || end < start) errors.push("invalid_event_times");
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone || "invalid" })
        .format();
    } catch {
      errors.push("invalid_timezone");
    }
  }
  // Source coordinates can be default New York points. Retain them in raw only;
  // the regular geography review must corroborate any new physical location.
  return {
    sourceId,
    sourceName: "queer-connect",
    entityType,
    name,
    title: name,
    category: kind === "venues" ? "event-venue" : "other",
    description,
    images,
    website_url: website,
    contacts: {
      website,
      email: qcText(raw.email) || null,
      phone: qcText(raw.phone) || null,
    },
    location: {
      address: raw.map_hidden ? null : address || null,
      city: qcText(venue.city) || null,
      state: qcText(venue.state ?? venue.stateprovince) || null,
      country: qcText(venue.country) || null,
      postal_code: qcText(venue.zip) || null,
      lat: null,
      lng: null,
    },
    start_date: start,
    end_date: end,
    timezone,
    venue_name: qcText(venue.venue) || null,
    event_type: categories.some((c) => /drag/i.test(c))
      ? "drag"
      : categories.some((c) => /pride/i.test(c))
      ? "pride"
      : categories.some((c) => /festival/i.test(c))
      ? "festival"
      : "other",
    is_recurring: raw.is_recurring === true,
    metadata: {
      source: "queer-connect",
      id: sourceId,
      url: qcUrl(raw.permalink ?? raw.url),
      directory: raw.directory ?? null,
      categories,
      roles: kind === "organizers"
        ? ["organizer"]
        : kind === "venues"
        ? ["venue"]
        : entityType === "personality"
        ? []
        : Number(raw.directory) === 105
        ? ["community"]
        : Number(raw.directory) === 759
        ? ["support"]
        : ["seller"],
      venue_source_id: kind === "events" && venue.id
        ? `venue:${venue.id}`
        : null,
      organizer_source_ids: kind === "events"
        ? list(raw.organizer).map((o) => `organizer:${o.id}`)
        : [],
      organizer_name: kind === "events"
        ? list(raw.organizer).map((o) => qcText(o.organizer)).filter(Boolean)
          .join(", ")
        : null,
      classification_required: entityType === "personality",
      reference_kind: referenceKind,
      validation_errors: errors,
      rejected_website: raw.website && !website ? raw.website : null,
    },
  };
}

export async function fetchQcPage(
  kind: QcKind,
  page: number,
  fetcher: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
  budgetMs = 106500,
) {
  let last: unknown;
  const deadline = Date.now() + budgetMs;
  for (let attempt = 0; attempt < 3; attempt++) {
    const attemptStarted = Date.now();
    try {
      const r = await fetcher(qcEndpoint(kind, page, attempt > 0), {
        headers: {
          "User-Agent":
            "QueerGuideBot/1.0 (+https://queer.guide; directory import)",
        },
        signal: AbortSignal.timeout(
          Math.max(
            1,
            Math.min(
              90000,
              Math.floor(
                (deadline - Date.now()) / (attempt === 0 ? 1 : 3 - attempt),
              ),
            ),
          ),
        ),
      });
      if (fetcher === fetch) {
        console.info(
          JSON.stringify({
            source: "queer-connect",
            kind,
            page,
            attempt,
            phase: "headers",
            status: r.status,
            elapsed_ms: Date.now() - attemptStarted,
          }),
        );
      }
      if (!r.ok) {
        if (
          r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status)
        ) throw new QcPermanentError(`Source HTTP ${r.status}`);
        throw new Error(`Source HTTP ${r.status}`);
      }
      return qcPage(kind, await r.json(), r.headers);
    } catch (e) {
      last = e;
      if (fetcher === fetch) {
        console.warn(
          JSON.stringify({
            source: "queer-connect",
            kind,
            page,
            attempt,
            elapsed_ms: Date.now() - attemptStarted,
            error: e instanceof Error ? e.message : String(e),
          }),
        );
      }
      if (e instanceof QcPermanentError) throw e;
      if (attempt < 2) await sleep(500 * 2 ** attempt);
    }
  }
  throw last;
}
class QcPermanentError extends Error {}

/** Retain a reviewed geographic reference while its source address is unchanged. */
export function preserveQcReference(next: QcRaw, previous: QcRaw): QcRaw {
  const prior = object(previous.metadata).reference_kind ??
    previous.reference_kind;
  if (
    !object(next.metadata).reference_kind && prior &&
    qcText(object(next.location).address) ===
      qcText(object(previous.location).address)
  ) {
    return {
      ...next,
      metadata: { ...object(next.metadata), reference_kind: prior },
    };
  }
  return next;
}
