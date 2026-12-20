/**
 * Open-now computation for venue `hours` jsonb.
 *
 * `venues.hours` holds three machine-readable shapes (measured 2026-11-22 in
 * functions/_lib/venueHours.ts, which reads all three for JSON-LD):
 *   - `regular` [{day: 1-7 (Mon-Sun), open: "HHMM", close: "HHMM" | "+HHMM"}]
 *     where a `+` on close means the slot runs past midnight;
 *   - `weekly`  [{day: "MO".."SU", start: "HH:MM", end: "HH:MM"}];
 *   - day keys  {mon: "3pm–2am", tue: "Closed", …} or {mon: [{open, close}]},
 *     sometimes stored as a JSON string.
 * `toRegularSlots` turns any of them into `regular`, so every reader works on
 * one shape. Until 2026-12-19 the site read `regular` only, and venues in the
 * other two shapes showed neither "open now" nor an hours table.
 * A precomputed `hours.open_now` also exists but is stale (frozen at scrape
 * time), so we recompute instead.
 */

export interface HoursSlot {
  day: number; // 1 = Monday … 7 = Sunday
  open: string; // "HHMM"
  close: string; // "HHMM" or "+HHMM" (past midnight)
}

interface HoursShape {
  display?: string;
  regular?: HoursSlot[];
  open_now?: boolean;
}

const DAY_KEYS: Record<string, number> = {
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
  sun: 7,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6,
  su: 7,
};

/**
 * "5pm" "10:30 AM" "17:00" "1700" "24:00" → minutes from midnight, or null.
 * Mirrors parseClock in functions/_lib/venueHours.ts (parity-tested): a bare
 * "5" is refused because it says nothing about am/pm.
 */
export function parseClockMinutes(raw: string): number | null {
  const s = raw.trim().replace(/^\+/, '').toLowerCase();
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const mer = m[3]?.[0];
  if (min > 59) return null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    if (mer === 'a' && h === 12) h = 0;
    if (mer === 'p' && h !== 12) h += 12;
  } else if (!m[2] && s.length <= 2) {
    return null;
  }
  if (h === 24 && min === 0) h = 0;
  if (h > 23) return null;
  return h * 60 + min;
}

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`;

/** One slot from two clock minutes; a close at or before the open runs past midnight. */
function makeSlot(day: number, open: number, close: number): HoursSlot {
  return { day, open: hhmm(open), close: close <= open ? `+${hhmm(close)}` : hhmm(close) };
}

/** "3pm–2am" / "11:30 AM - 10:00 PM, 6 PM - 11 PM" → [open, close] pairs; [] for closed; null if unreadable. */
function parseRanges(value: string): Array<[number, number]> | null {
  const v = value.trim();
  if (!v || /^closed$/i.test(v)) return [];
  if (/^(open )?24\s*hours$/i.test(v)) return [[0, 24 * 60 - 1]];
  const out: Array<[number, number]> = [];
  for (const part of v.split(/\s*[,;]\s*/)) {
    const m = /^(.+?)\s*(?:–|—|-|\bto\b)\s*(.+)$/i.exec(part);
    if (!m) return null;
    const open = parseClockMinutes(m[1]);
    const close = parseClockMinutes(m[2]);
    if (open == null || close == null) return null;
    out.push([open, close]);
  }
  return out;
}

/**
 * Any structured `hours` shape → `regular` slots, or null when the row has no
 * structured hours. A day whose text cannot be read is dropped, never guessed.
 */
export function toRegularSlots(hours: unknown): HoursSlot[] | null {
  let h = hours;
  if (typeof h === 'string' && h.trim().startsWith('{')) {
    try {
      h = JSON.parse(h);
    } catch {
      return null;
    }
  }
  if (!h || typeof h !== 'object' || Array.isArray(h)) return null;
  const rec = h as Record<string, unknown>;

  if (Array.isArray(rec.regular) && rec.regular.length > 0) return rec.regular as HoursSlot[];

  const out: HoursSlot[] = [];
  if (Array.isArray(rec.weekly)) {
    for (const e of rec.weekly as Array<Record<string, unknown>>) {
      const day = DAY_KEYS[String(e?.day ?? '').toLowerCase()];
      const open = parseClockMinutes(String(e?.start ?? ''));
      const close = parseClockMinutes(String(e?.end ?? ''));
      if (day && open != null && close != null) out.push(makeSlot(day, open, close));
    }
    if (out.length) return out;
  }
  for (const [key, value] of Object.entries(rec)) {
    const day = DAY_KEYS[key.toLowerCase()];
    if (!day) continue;
    if (typeof value === 'string') {
      for (const [open, close] of parseRanges(value) ?? []) out.push(makeSlot(day, open, close));
    } else if (Array.isArray(value)) {
      // {mon: [{open: "09:00", close: "17:00"}]}
      for (const e of value as Array<Record<string, unknown>>) {
        const open = parseClockMinutes(String(e?.open ?? ''));
        const close = parseClockMinutes(String(e?.close ?? ''));
        if (open != null && close != null) out.push(makeSlot(day, open, close));
      }
    }
  }
  return out.length ? out : null;
}

/** Parse "HHMM" / "+HHMM" into minutes-from-midnight (close may exceed 1440). */
function toMinutes(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const overnight = raw.startsWith('+');
  const digits = raw.replace('+', '').padStart(4, '0');
  const h = Number(digits.slice(0, 2));
  const m = Number(digits.slice(2, 4));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m + (overnight ? 24 * 60 : 0);
}

/** JS getDay() (0=Sun..6=Sat) → scraper day (1=Mon..7=Sun). */
function jsDayToSlotDay(jsDay: number): number {
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Returns true/false if hours are known, null when there's no usable data.
 * Accepts the raw jsonb value (unknown) so callers don't need to pre-type it.
 */
export function isOpenNow(hours: unknown, now: Date = new Date()): boolean | null {
  const slots = toRegularSlots(hours);
  if (!slots || slots.length === 0) return null;

  const today = jsDayToSlotDay(now.getDay());
  const yesterday = today === 1 ? 7 : today - 1;
  const nowMin = now.getHours() * 60 + now.getMinutes();

  for (const slot of slots) {
    const open = toMinutes(slot.open);
    const close = toMinutes(slot.close);
    if (open == null || close == null) continue;

    // Same-day slot.
    if (slot.day === today && nowMin >= open && nowMin < close) return true;

    // Overnight slot opened yesterday and still running after midnight.
    if (slot.day === yesterday && close > 24 * 60 && nowMin < close - 24 * 60) {
      return true;
    }
  }
  return false;
}

/** Human-readable hours summary, when the scraper captured one. */
export function hoursDisplay(hours: unknown): string | null {
  if (!hours || typeof hours !== 'object') return null;
  const d = (hours as HoursShape).display;
  return typeof d === 'string' && d.trim() ? d.trim() : null;
}
