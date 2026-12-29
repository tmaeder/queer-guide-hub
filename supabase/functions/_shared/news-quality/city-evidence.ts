// Only article prose may establish a news CITY mention. This does not infer a
// person's residence, publisher location, or an adjacent state's identity.
import { normalizeRegion, US_STATE_BY_ABBR } from '../city-collision-guard.ts'

export interface NewsCity {
  id: string
  name: string
  region_name: string | null
  region_code?: string | null
  shell_status?: string | null
  name_en?: string | null
  name_local?: string | null
}
export const mentionKey = (s: string) =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const stateEntries = Object.entries(US_STATE_BY_ABBR).filter(([abbr]) => abbr.length === 2)
const states = new Set(stateEntries.map(([, name]) => mentionKey(name)))
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const dcAliases = ['Washington, D.C.', 'Washington DC', 'District of Columbia']
const nyAliases = ['New York City', 'NYC']
const withoutMarks = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '')
const phrasePattern = (s: string) => mentionKey(s).split(' ').filter(Boolean).map(escape).join('[ .’\\-]+')
const whole = (p: string) => `(?<![\\p{L}\\p{N}])${p}(?![\\p{L}\\p{N}])`

/** Strip source URL/credit/masthead text, not actual article assertions. Keep
 * headline/body and paragraphs separate so a qualifier cannot bridge them. */
export function newsCityProse(headline: string, body: string): string[] {
  return [headline, body].flatMap(text => withoutMarks(text ?? '')
    .replace(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+/gi, ' ')
    .replace(/\b(?:[\w-]+\.)+(?:com|org|net|news|co|gov|edu)\b/gi, ' ')
    .replace(/\((?:[^()]{0,60}\b(?:photo|image)\s+(?:credit|by|courtesy))[^()]*\)/gi, ' ')
    .replace(/\b(?:Washington Blade|New York Times|Los Angeles Times|San Francisco Chronicle|Boston Globe)\b/gi, ' ')
    .split(/[\r\n]+/)
    .filter(line => !/^\s*(?:(?:photo|image|picture|illustration|caption)\s*(?:credit\b|by\b|courtesy\b|:)|©|copyright\b)/i.test(line)))
}
const literal = (parts: string[], label: string) => {
  const key = mentionKey(label)
  return !!key && parts.some(s => ` ${mentionKey(s)} `.includes(` ${key} `))
}
const hasAlias = (parts: string[], aliases: string[]) => aliases.some(a => literal(parts, a))
const commonPersonalCityNames = new Set(['charlotte','paris','madison','sydney','florence','alexandria','victoria','brooklyn','austin'])
// Established event labels can name a city without locating this particular
// article's event (e.g. a report about a campaign staged elsewhere). Keep
// these exact labels actionable, but never treat them alone as location proof.
const knownCityEventLabels: Record<string, string[]> = {
  paris: ['Paris Fashion Week'],
  sydney: ['Sydney Mardi Gras', 'Sydney Gay and Lesbian Mardi Gras', 'Sydney Gay & Lesbian Mardi Gras'],
}
function locativeMention(parts: string[], name: string): boolean {
  const key = mentionKey(name)
  return parts.some(text => {
    const words = ` ${mentionKey(text)} `
    return ['in','at','from','near','to','around','city of'].some(p => words.includes(` ${p} ${key} `)) ||
      ['city','based','brewery','bar','venue','pride','festival','residents','residential','mayor','city council','hosts','hosted'].some(p => words.includes(` ${key} ${p} `))
  })
}
const dcKey = (s: string) => dcAliases.some(a => mentionKey(s) === mentionKey(a))
const nyKey = (s: string) => nyAliases.some(a => mentionKey(s) === mentionKey(a))
export function newsCityLookupName(hint: string, parts: string[]): string {
  if (dcKey(hint) || (mentionKey(hint) === 'washington' && hasAlias(parts, dcAliases))) return 'Washington, D.C.'
  if (nyKey(hint)) return 'New York'
  return hint
}

type Qualified = { base: string; region: string; stateCode: string }
export function qualifiedUSHint(hint: string): Qualified | null {
  const [base, suffix, ...rest] = hint.split(',').map(s => s.trim())
  if (!base || !suffix || rest.length) return null
  const match = stateEntries.find(([abbr, state]) => mentionKey(suffix) === mentionKey(state) || suffix.toLowerCase() === abbr)
  return match ? { base, region: match[1], stateCode: `US-${match[0].toUpperCase()}` } : null
}

/** Do not treat the region as part of the city mention when a catalogue label
 * is explicitly comma-qualified and its recorded region confirms that suffix. */
export function baseCityName(city: NewsCity): string {
  const comma = city.name.lastIndexOf(',')
  if (comma < 1) return city.name
  const suffix = city.name.slice(comma + 1).trim()
  const region = normalizeRegion(city.region_name)
  if (region && normalizeRegion(suffix) === region) return city.name.slice(0, comma).trim()
  return city.name
}

function adjacent(parts: string[], city: string, region: string, abbreviation = false): boolean {
  const c = phrasePattern(city), r = phrasePattern(region)
  if (!c || !r) return false
  // Full state/region names may follow directly; short abbreviations require
  // punctuation AND uppercase in the original prose (avoid IN/OR/ME as words).
  const sep = abbreviation ? '[ \\t]*(?:,|\\()[ \\t]*' : '(?:[ \\t]+|[ \\t]*(?:,|\\(|–|—)[ \\t]*)'
  const cityRe = new RegExp(whole(c) + sep + whole(r), abbreviation ? 'gu' : 'giu')
  if (!abbreviation) return parts.some(t => { cityRe.lastIndex = 0; return cityRe.test(t) })
  const prefix = new RegExp(whole(c) + sep, 'giu')
  return parts.some(t => [...t.matchAll(prefix)].some(m => {
    const rest = t.slice((m.index ?? 0) + m[0].length)
    return new RegExp('^' + escape(region.toUpperCase()) + '(?![\\p{L}\\p{N}])', 'u').test(rest)
  }))
}

export function adjacentUSStates(parts: string[], city: string): Set<string> {
  const out = new Set<string>()
  for (const [abbr, state] of stateEntries) {
    if (adjacent(parts, city, state) || adjacent(parts, city, abbr, true)) out.add(`US-${abbr.toUpperCase()}`)
  }
  return out
}

const knownRegions: Record<string,string> = {
  'CA-AB':'Alberta','CA-BC':'British Columbia','CA-MB':'Manitoba','CA-NB':'New Brunswick','CA-NL':'Newfoundland and Labrador',
  'CA-NS':'Nova Scotia','CA-ON':'Ontario','CA-PE':'Prince Edward Island','CA-QC':'Quebec','CA-SK':'Saskatchewan',
  'AU-NSW':'New South Wales','AU-VIC':'Victoria','AU-QLD':'Queensland','AU-SA':'South Australia','AU-WA':'Western Australia',
  'AU-TAS':'Tasmania','AU-ACT':'Australian Capital Territory','AU-NT':'Northern Territory',
}
function adjacentKnownRegions(parts: string[], base: string): Set<string> {
  const claims = adjacentUSStates(parts, base)
  for (const [code, region] of Object.entries(knownRegions)) if (adjacent(parts, base, region)) claims.add(code)
  return claims
}

export function candidateRegionMatches(parts: string[], city: NewsCity): boolean {
  const base = baseCityName(city)
  const code = city.region_code ?? ''
  if (/^US-[A-Z]{2}$/.test(code)) {
    const claim = adjacentUSStates(parts, base)
    if (claim.has(code)) return true
    if (code === 'US-DC' && hasAlias(parts, dcAliases)) return true
    return false
  }
  const region = knownRegions[code] ?? city.region_name?.trim() ?? ''
  return !!region && region.length > 3 && adjacent(parts, base, region)
}

/** Full mention is eligible for exact linking; a separately named base of a
 * comma-qualified catalogue label remains reviewable, not a guessed link. */
export function cityMention(parts: string[], city: NewsCity): 'full' | 'base' | 'event-label' | null {
  if (city.region_code === 'US-DC') return hasAlias(parts, dcAliases) ? 'full' : null
  if (city.region_code === 'US-NY' && mentionKey(city.name) === 'new york' && hasAlias(parts, nyAliases)) return 'full'
  const base = baseCityName(city)
  const name = mentionKey(city.name)
  if (states.has(name)) {
    // A bare state name is not proof of a city, even if an identically named
    // city row exists. Explicit city wording or adjacent state is sufficient
    // for review, with normal collision checks still applying.
    const explicit = candidateRegionMatches(parts, city) ||
      literal(parts, `city of ${city.name}`) || literal(parts, `${city.name} city`)
    return explicit ? 'full' : null
  }
  if (literal(parts, city.name) || [city.name_en, city.name_local].some(a => !!a && literal(parts, a!))) {
    if (commonPersonalCityNames.has(name) && !candidateRegionMatches(parts, city) && !locativeMention(parts, city.name)) {
      return hasAlias(parts, knownCityEventLabels[name] ?? []) ? 'event-label' : null
    }
    return 'full'
  }
  if (base !== city.name && literal(parts, base)) return 'base'
  return null
}

/** Explicit adjacent qualifiers are stronger than arbitrary state words. A
 * contradictory explicit qualifier is always a veto, even for a unique name. */
export function adjacentRegionContradiction(parts: string[], city: NewsCity): boolean {
  const base = baseCityName(city)
  const claims = adjacentKnownRegions(parts, base)
  return claims.size > 0 && (!city.region_code || claims.size !== 1 || !claims.has(city.region_code))
}
