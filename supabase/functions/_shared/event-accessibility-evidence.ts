// Event-only scope. A venue's accessible performance policy is not proof
// that a particular occurrence offers it. Unknown source identity, date/time
// or ambiguous wording is held, never promoted by model confidence.
import { accessibilityEvidenceVerdict } from './accessibility-evidence.ts'

const OCCURRENCE = new Set(['audio-description', 'captioning', 'sign-language-interpreted', 'relaxed-performance', 'interpreter-available'])
const LOCAL_TERMS: Record<string, string[]> = {
  'audio-description': ['\\baudiodeskription\\b'],
  captioning: ['\\buntertitel(?:ung)?\\b'],
  'sign-language-interpreted': ['gebärdensprache', 'gebärdensprachdolmetsch'],
  'relaxed-performance': ['entspannte[n]?\\s+vorstellung'],
}
const normalize = (value: unknown): string => typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, ' ').trim() : ''
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const key = (s: unknown) => ' ' + normalize(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
const fold = (s: string) => normalize(s).toLowerCase()
const pad = (n: number) => String(n).padStart(2, '0')

export interface LocalOccurrence { date: string; time: string; timezone: string }

/** Require a confirmed, genuinely timed instant and a named zone. Do not
 * convert a date-only UTC marker or a repeated DST wall clock into proof. */
export function eventAccessibilityOccurrence(ev: Record<string, unknown>): LocalOccurrence | null {
  const start = normalize(ev.start_date)
  const zone = normalize(ev.timezone)
  const schedule = object(ev.schedule)
  if (ev.is_recurring === true || ['recurrence', 'opening_hours'].includes(normalize(schedule.kind))) return null
  const provenance = object(object(ev.field_provenance).start_date)
  const precision = normalize(provenance.precision)
  const timeStatus = normalize(provenance.time_status)
  if (ev.date_status !== 'confirmed' || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_.+\-]+)+)$/.test(zone)
    || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(start)
    || (precision && !['minute', 'datetime'].includes(precision))
    || (timeStatus && !['confirmed', 'explicit', 'exact'].includes(timeStatus))) return null
  const millis = Date.parse(start)
  if (!Number.isFinite(millis)) return null
  const end = Date.parse(normalize(ev.end_date))
  if (Number.isFinite(end) && (end <= millis || end - millis >= 24 * 60 * 60_000)) return null
  const instant = new Date(millis)
  if (instant.getUTCSeconds() !== 0 || instant.getUTCMilliseconds() !== 0) return null
  if (!precision && instant.getUTCHours() === 0 && instant.getUTCMinutes() === 0) return null
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const wall = (ms: number) => {
      const parts = fmt.formatToParts(new Date(ms))
      const p = (type: string) => parts.find(v => v.type === type)?.value ?? ''
      return { date: `${p('year')}-${p('month')}-${p('day')}`, time: `${p('hour')}:${p('minute')}` }
    }
    const local = wall(millis)
    // A repeated local clock at a DST fold is not an exact occurrence when
    // the organizer's quoted schedule contains no UTC offset.
    for (const delta of [-120,-90,-60,-30,30,60,90,120]) {
      const other = wall(millis + delta * 60_000)
      if (other.date === local.date && other.time === local.time) return null
    }
    return { ...local, timezone: zone }
  } catch { return null }
}

const months: Record<string, number> = {
  january:1, januar:1, february:2, februar:2, march:3, märz:3, maerz:3,
  april:4, may:5, mai:5, june:6, juni:6, july:7, juli:7, august:8,
  september:9, october:10, oktober:10, november:11, december:12, dezember:12,
}
const monthRe = Object.keys(months).join('|')
function calendarDate(y: number, m: number, d: number): string | null {
  const raw = `${y}-${pad(m)}-${pad(d)}`
  const parsed = new Date(raw + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === raw ? raw : null
}
/** Only unambiguous full-year ISO, dotted European, or named English/German
 * dates. Numeric slash dates are not resolved by locale guessing. */
function dates(quote: string): Set<string> {
  const out = new Set<string>()
  const add = (y: string, m: number, d: string) => { const date = calendarDate(Number(y), m, Number(d)); out.add(date ?? 'invalid') }
  for (const m of quote.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) add(m[1], Number(m[2]), m[3])
  for (const m of quote.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/g)) add(m[3], Number(m[2]), m[1])
  for (const m of quote.matchAll(new RegExp(`\\b(\\d{1,2})\\.?\\s+(${monthRe})\\s+(20\\d{2})\\b`, 'gi'))) add(m[3], months[m[2].toLowerCase()], m[1])
  for (const m of quote.matchAll(new RegExp(`\\b(${monthRe})\\s+(\\d{1,2}),?\\s+(20\\d{2})\\b`, 'gi'))) add(m[3], months[m[1].toLowerCase()], m[2])
  return out
}
function times(quote: string): Set<string> {
  const out = new Set<string>()
  for (const m of quote.matchAll(/\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?\b/gi)) {
    let h = Number(m[1]); const min = Number(m[2])
    const ampm = m[3]?.toLowerCase().replace(/\./g,'')
    if (ampm) { if (h < 1 || h > 12) continue; h = (h % 12) + (ampm === 'pm' ? 12 : 0) }
    if (h > 23 || min > 59) continue
    out.add(`${pad(h)}:${pad(min)}`)
  }
  return out
}
function matchesOccurrence(quote: string, occurrence: LocalOccurrence, title: unknown): boolean {
  // Ambiguous numeric dates, partial day ranges and date/time lists cannot
  // establish a single occurrence.
  if (/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{1,2}\.?\s*[–—-]\s*\d{1,2}\.?\s+\p{L}/u.test(quote)) return false
  const dateSet = dates(quote), timeSet = times(quote)
  const wanted = key(title)
  return wanted.trim().length >= 4 && key(quote).includes(wanted)
    && dateSet.size === 1 && dateSet.has(occurrence.date)
    && timeSet.size === 1 && timeSet.has(occurrence.time)
}

// Even a real quote can explicitly deny or qualify availability. The common
// evidence guard detects negation before a term; also refuse post-term or
// conditional wording on these higher-risk occurrence claims.
const UNCERTAIN = /\b(?:not|no|never|without|unavailable|cancelled|canceled|by request|upon request|if available|subject to|may be|selected dates|certain dates|nicht|kein(?:e|en|er|es)?|ohne|entfällt|abgesagt|auf anfrage|nur auf anfrage|bestimmten veranstaltungen)\b/i

// Generic text must connect the service and the performance in one
// assertion, not a venue paragraph followed by an unrelated calendar row.
// Allow date punctuation and a terminal full stop, not multiple statements.
function singleAvailabilityClause(quote: string): boolean {
  const rest = quote.replace(/\b\d{1,2}\.\d{1,2}\.20\d{2}\b/g,'date')
    .replace(/\b\d{1,2}\.\s+(?=\p{L})/gu,'day ')
    .replace(/\b[ap]\.m\.?(?!\w)/gi,'clock').replace(/[.!?]$/,'')
  if (/[.!?;|]/.test(rest)) return false
  return /\b(?:with|provided|available|offered|features|includes|captioned|interpreted|audio[- ]described|relaxed performance|mit|angeboten|verfügbar|untertitelt|gedolmetscht|entspannte[n]? vorstellung)\b/i.test(quote)
}

function https(raw: unknown): URL | null {
  try {
    const u = new URL(normalize(raw))
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
    u.hash = ''
    return u
  } catch { return null }
}
function palastPage(ev: Record<string, unknown>, sourceUrl: unknown): boolean {
  const u = https(sourceUrl), website = https(ev.website)
  return !!u && !!website && ['palast.berlin','www.palast.berlin'].includes(u.hostname)
    && ['palast.berlin','www.palast.berlin'].includes(website.hostname)
    && u.pathname.replace(/\/$/,'') === '/info/gaeste-mit-behinderung/audiodeskription'
    && !u.search && key(ev.title) === key('BLINDED by DELIGHT')
}

/** Organizer identity is not inferred from a model, a ticket domain, or a
 * generic directory URL. Other publishers need an explicit existing
 * primary-organizer website receipt matching the exact page. */
function verifiedOrganizerPage(ev: Record<string, unknown>, sourceUrl: unknown): boolean {
  const page = https(sourceUrl), website = https(ev.website)
  const provenance = object(object(ev.field_provenance).website)
  const source = normalize(provenance.source)
  const receipts = [provenance.source_url, ...(Array.isArray(provenance.source_urls) ? provenance.source_urls : [])]
  return !!page && !!website && page.href === website.href
    && ['primary_organizer_local_hours:v1','primary_programme_and_publisher_identity:v1'].includes(source)
    && receipts.some(r => https(r)?.href === page.href)
}

type PalastEvidence = { heading: string; row: string }
/** Specific official accessibility schedule: its heading establishes the
 * service and the dated rows are bounded by the actual Termine/Kartenbuchung
 * section. A generic theatre page or another date never qualifies. */
export function palastAccessibilityEvidence(ev: Record<string, unknown>, pageText: string, sourceUrl: unknown): PalastEvidence | null {
  if (!palastPage(ev, sourceUrl)) return null
  const occurrence = eventAccessibilityOccurrence(ev)
  if (!occurrence) return null
  const page = normalize(pageText)
  const heading = /Vorstellungen mit Audiodeskription/i.exec(page)
  const section = page.toLowerCase().lastIndexOf('die nächsten termine')
  const end = page.toLowerCase().indexOf('kartenbuchung', section + 'die nächsten termine'.length)
  if (!heading || section <= heading.index || end <= section || end-section > 2500) return null
  const rows = page.slice(section,end).matchAll(/\b\d{2}\.\d{2}\.20\d{2}\s+BLINDED by DELIGHT\s+\d{2}:\d{2}\s+Uhr\b/gi)
  const matches = [...rows].map(m => m[0]).filter(row => matchesOccurrence(row,occurrence,ev.title))
  return matches.length === 1 ? {heading:heading[0],row:matches[0]} : null
}

/** Supply the actual bounded schedule row, if it falls beyond the existing
 * source text budget. Never manufacture occurrence evidence or fetch a page. */
export function eventAccessibilityPromptExcerpt(ev: Record<string, unknown>, pageText: string, sourceUrl: unknown): string | undefined {
  const proof = palastAccessibilityEvidence(ev,pageText,sourceUrl)
  return proof ? `${proof.heading}\n${proof.row}` : undefined
}

export interface EventAccessibilityResult {
  kept: string[]
  reviewOnly: Array<{ slug: string; quote: string; feature_quote?: string }>
  refused: Array<{ slug: string; reason: string }>
}
export function eventAccessibilityEvidence(ev: Record<string, unknown>, ai: Record<string, unknown>, pageText: string, sourceUrl?: string): EventAccessibilityResult {
  const kept: string[] = [], reviewOnly: EventAccessibilityResult['reviewOnly'] = [], refused: EventAccessibilityResult['refused'] = []
  const quotes = object(ai.field_evidence)
  const page = fold(pageText)
  const occurrence = eventAccessibilityOccurrence(ev)
  for (const slug of [...new Set((Array.isArray(ai.accessibility_attributes) ? ai.accessibility_attributes : []).filter((x): x is string => typeof x === 'string').map(normalize).filter(Boolean))].slice(0,30)) {
    const specific = normalize(quotes[`accessibility_attributes.${slug}`])
    const quote = specific || (!OCCURRENCE.has(slug) ? normalize(quotes.accessibility_attributes) : '')
    if (!quote || quote.length < 8 || !page || !page.includes(fold(quote))) {
      refused.push({slug,reason:'missing_grounded_slug_quote'}); continue
    }
    if (!OCCURRENCE.has(slug)) {
      const verdict = accessibilityEvidenceVerdict(slug,[{field:slug,quote}],pageText)
      if (verdict.ok) kept.push(slug)
      else refused.push({slug,reason:verdict.reason})
      continue
    }
    if (!occurrence || ai.extracted_date !== occurrence.date || ai.extracted_start_time !== occurrence.time) {
      refused.push({slug,reason:'missing_exact_local_occurrence'}); continue
    }
    if (quote.length > 250 || UNCERTAIN.test(quote) || !matchesOccurrence(quote,occurrence,ev.title)) {
      refused.push({slug,reason:'occurrence_quote_mismatch'}); continue
    }
    const palast = slug === 'audio-description' ? palastAccessibilityEvidence(ev,pageText,sourceUrl) : null
    if (palast && fold(quote) === fold(palast.row)) {
      const verdict = accessibilityEvidenceVerdict(slug,[{field:slug,quote:palast.heading}],pageText,LOCAL_TERMS[slug])
      if (verdict.ok) { kept.push(slug); reviewOnly.push({slug, quote, feature_quote:palast.heading}); continue }
    }
    if (!verifiedOrganizerPage(ev,sourceUrl)) {
      refused.push({slug,reason:'organizer_occurrence_source_unverified'}); continue
    }
    if (!singleAvailabilityClause(quote)) {
      refused.push({slug,reason:'service_not_bound_to_occurrence'}); continue
    }
    const verdict = accessibilityEvidenceVerdict(slug,[{field:slug,quote}],pageText,LOCAL_TERMS[slug])
    if (verdict.ok) { kept.push(slug); reviewOnly.push({slug, quote}) }
    else refused.push({slug,reason:verdict.reason})
  }
  return {kept,reviewOnly,refused}
}
