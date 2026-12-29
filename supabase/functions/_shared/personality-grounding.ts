// Mechanical checks behind personality-source-verify. Pure, no I/O.
//
// The LLM proposes quotes; nothing it says about itself counts. A field is
// grounded only when every quote it cites is a verbatim substring of the text we
// fetched (whitespace/case/quote-style normalised), and — for the two community
// fields — at least one quote carries an explicit LGBTQ+ term. Its confidence is
// never read: a self-reported score has been measured unreliable here twice
// (tag prose judge, tag relation verifier).

const COMMUNITY_FIELDS = ['lgbti_details', 'lgbti_connection'] as const
export const CONNECTIONS = ['community_member', 'activist', 'ally', 'representation'] as const
export type Connection = (typeof CONNECTIONS)[number]

/** personality_sources.raw.connection_basis the claim guard expects per category. */
export const CONNECTION_BASIS: Record<Connection, string> = {
  community_member: 'identity',
  activist: 'activism',
  ally: 'allyship',
  representation: 'cultural_work',
}

const MIN_QUOTE = 12

function normalizeText(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/­/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** True when `quote` appears verbatim (after normalisation) in `source`. */
export function quoteInSource(quote: unknown, source: string): boolean {
  if (typeof quote !== 'string') return false
  const q = normalizeText(quote).replace(/^["']|["']$/g, '').trim()
  if (q.length < MIN_QUOTE) return false
  return normalizeText(source).includes(q)
}

// Explicit terms only. Bare "trans" is matched as a word so "transfer" is not.
const LGBTQ_TERM =
  /\b(lgbt\w*|lgbtq\w*|lgbti\w*|queer|gay|lesbian|bisexual|transgender|trans|non-?binary|intersex|asexual|pansexual|genderqueer|two-spirit|homosexual\w*|same-sex|drag (queen|king|artist|performer)|pride (march|parade|month|festival)|came out as (gay|lesbian|bisexual|trans\w*|queer|non-?binary))\b/i

export function hasLgbtqTerm(quote: string): boolean {
  return LGBTQ_TERM.test(normalizeText(quote))
}

export type FieldVerdict = { ok: true } | { ok: false; reason: string }

/**
 * Grounding verdict for one field: every quote verbatim in the source, at least
 * one quote, and an explicit LGBTQ+ term for the community fields.
 */
export function groundingVerdict(field: string, quotes: unknown, sourceText: string | readonly string[]): FieldVerdict {
  if (!Array.isArray(quotes) || quotes.length === 0) return { ok: false, reason: 'no_quote' }
  if (quotes.length > 4) return { ok: false, reason: 'too_many_quotes' }
  const spans = typeof sourceText === 'string' ? [sourceText] : sourceText
  for (const q of quotes) {
    if (!spans.some((span) => quoteInSource(q, span))) return { ok: false, reason: 'quote_not_in_source' }
  }
  if ((COMMUNITY_FIELDS as readonly string[]).includes(field) &&
      !quotes.some((q) => hasLgbtqTerm(String(q)))) {
    return { ok: false, reason: 'no_explicit_lgbtq_term' }
  }
  return { ok: true }
}

const chars = (s: unknown) => Array.from(String(s ?? '').trim()).length

/** The publication gate's shape rules, mirrored from personality_editorial_publication_guard. */
export function fieldShapeOk(field: string, value: unknown): boolean {
  if (field === 'description') return chars(value) >= 120 && chars(value) <= 240
  if (field === 'lgbti_details') return chars(value) >= 80
  if (field === 'lgbti_connection') return (CONNECTIONS as readonly string[]).includes(String(value ?? ''))
  return chars(value) > 0
}

/** Identity for a non-Wikipedia page: full name present, plus birth year when we know one. */
export function pageNamesPerson(text: string, name: string, birthDate: string | null): boolean {
  const t = normalizeText(text)
  if (!name || !t.includes(normalizeText(name))) return false
  if (birthDate) return new RegExp(`\\b${birthDate.slice(0, 4)}\\b`).test(t)
  return true
}

/** Hosts whose pages are link hubs or logins, not prose about the person. */
const SKIP_HOSTS = /(^|\.)(instagram\.com|linktr\.ee|linkedin\.com|twitch\.tv|music\.apple\.com|facebook\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com)$/i

export function usableSourceUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !/^https:\/\/[^/\s]+/.test(url)) return false
  try { return !SKIP_HOSTS.test(new URL(url).hostname) } catch { return false }
}

export function htmlToText(html: string): { title: string; text: string } {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim()
  const text = html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;|&#8217;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&') // last, so '&amp;lt;' stays '&lt;' rather than becoming '<'
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim()
  return { title: decodeEntities(title), text }
}

function decodeEntities(s: string): string {
  return s.replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}
