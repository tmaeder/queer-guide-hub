import { localDateTime } from './official.ts'
import { extractJsonLdEvents, type JsonLdEvent } from '../_shared/jsonld-event.ts'
import { decodeEntities } from '../_shared/html-entities.ts'
import { parseIcs } from '../_shared/ics-parse.ts'
import { isBearadiseGuide } from '../_shared/bearadise-programme-scope.ts'
import { assertPublicHttpUrl } from '../_shared/ssrf-guard.ts'

export interface FestivalScan {
  festival_id: string
  edition_id: string
  name: string
  edition_title: string
  website: string
  programme_url: string | null
  start_date: string
  end_date: string
  city: string | null
  country: string | null
  timezone: string | null
  pending_urls: string[]
  visited_urls: string[]
  monitor_urls?: string[]
  lease_token: string
}

const AGGREGATORS = /(^|\.)(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|misterbandb\.com|travelgay\.com|queer-kalender\.nl|eventbrite\.[a-z.]+)$/i
const PROGRAMME = /movie|film|screen|spielplan|projection|\.pdf|program|schedule|calendar|what.?s.?on|events?|agenda|timetable|veranstaltung|kalender|programm|line.?up|\.ics(?:\?|$)/i
const EXCLUDE = /\.(?:jpg|jpeg|png|webp|svg|gif|mp4|zip|css|js)(?:\?|$)|\/archive\b|\/past-events\b|\/privacy\b|\/login\b/i
const host = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, '')

export function festivalUrl(raw: string, root?: string): URL {
  const url = assertPublicHttpUrl(raw)
  // Reject embedded URL credentials; no credential value exists here. ggignore
  const hasCredentials = Boolean(url.username) || Boolean(url.password) // ggignore
  if (hasCredentials || url.port || !url.hostname.includes('.') || AGGREGATORS.test(url.hostname)) {
    throw new Error('Official public festival website required')
  }
  if (root && host(url) !== host(new URL(root))) throw new Error('External programme link refused')
  if(root && host(new URL(root))==='queer.film' && /^\/wickedqueer(?:\/|$)/.test(new URL(root).pathname)
    && !/^\/(?:wickedqueer(?:\/|$)|festivals\/wicked-queer(?:-|\/|$))/.test(url.pathname)) throw new Error('Other organiser section refused')
  url.hash = ''
  return url
}

/** Extra organiser/venue URLs must be enrolled explicitly; publisher links cannot widen scope. */
export function programmeRoot(raw: string, scan: FestivalScan): string {
  const candidate=festivalUrl(raw);candidate.searchParams.delete('__qg_chunk');candidate.searchParams.delete('__qg_pdf_page')
  try {festivalUrl(candidate.href,scan.website);return scan.website} catch {
    const enrolled=(scan.monitor_urls??[]).find(url=>festivalUrl(url).href===candidate.href)
    if(!enrolled)throw Error('External programme link refused')
    return enrolled
  }
}

function programmePagination(raw: string): boolean {
  const url=new URL(raw)
  return [...url.searchParams].some(([key,value])=>/(?:^|_)page$|^paged$/.test(key)&&/^\d+$/.test(value)&&Number(value)>1)||/\/page\/\d+/.test(url.pathname)
}

/** Pagination must also outrank detail links already queued from the homepage. */
export function enqueueProgrammeLinks(queue: string[], links: string[], visited: Set<string>, limit=300): void {
  const merged=[...new Set([...queue,...links.filter(url=>!visited.has(url))])]
  const ordered=[...merged.filter(programmePagination),...merged.filter(url=>!programmePagination(url))].slice(0,limit)
  queue.splice(0,queue.length,...ordered)
}

/** Follow only actual programme/event links published by the festival itself. */
export function programmeLinks(html: string, pageUrl: string, root: string): string[] {
  const links: Array<{ url: string; score: number }> = []
  // Webflow's programme collection retains its public pagination endpoint even
  // when the visible Next control is hidden by the site's list-filter component.
  const current=new URL(pageUrl)
  if(host(current)==='queersicht.ch' && /\/programm-offiziell$/.test(current.pathname)
    && [...html.matchAll(/class=["'][^"']*\bspieltag\b[^"']*["']/g)].length>=100) {
    const page=Number(current.searchParams.get('416aca02_page')??'1')
    if(Number.isSafeInteger(page)&&page>=1) {
      const next=new URL(current);next.searchParams.set('416aca02_page',String(page+1))
      links.push({url:next.href,score:-2})
    }
  }
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = decodeEntities(m[2].replace(/<[^>]*>/g, ' '))
    try {
      const url = festivalUrl(new URL(decodeEntities(m[1]), pageUrl).href, root)
      if (!PROGRAMME.test(`${url.pathname} ${label}`) || EXCLUDE.test(url.href)) continue
      const pagination=programmePagination(url.href)
      links.push({ url: url.href, score: pagination ? -1 : url.search ? 2 : /program|schedule|timetable|\.ics/i.test(`${url.pathname} ${label}`) ? 0 : 1 })
    } catch { /* External, private or non-HTTP links are not crawl targets. */ }
  }
  return [...new Set(links.sort((a, b) => a.score - b.score).map((l) => l.url))]
}

export function programmeEvents(body: string, pageUrl: string): { events: JsonLdEvent[]; unsupported: number } {
  if (!/^\s*BEGIN:VCALENDAR/m.test(body)) {
    return { events: extractJsonLdEvents(body, pageUrl, new Date(0), isBearadiseGuide(pageUrl)), unsupported: 0 }
  }
  const parsed = parseIcs(body)
  return {
    unsupported: parsed.unsupported.length,
    events: parsed.events.filter((e) => e.status !== 'CANCELLED').map((e) => {
      let url = pageUrl
      if (e.url) {
        try {
          const published = festivalUrl(e.url, pageUrl)
          if (published.protocol === 'https:') url = published.href
        } catch { /* The captured calendar remains the source outside its publisher scope. */ }
      }
      return {
        title: e.summary, start: e.start.iso, end: e.end?.iso ?? null,
        description: e.description ?? null, url, image: null,
        venueName: e.location ?? null, street: null, city: null, country: null,
        region: null, postal: null, lat: null, lng: null, online: false,
      }
    }),
  }
}

const nameKey = (name: string) => name.toLowerCase().replace(/\b\d{4}\b/g, '').replace(/[^\p{L}\p{N}]/gu, '')

/** The festival's own name without the words that vary between its header and its catalogue title. */
function festivalKey(name: string, scan: FestivalScan): string {
  const generic = /\b(?:film|movie|cinema|kino)?[\s-]*(?:festivals?|fest|tage)\b/giu
  const key = nameKey(name.replace(generic, ' ').replace(/\b(?:film|edition)\b/giu, ' '))
  const city = nameKey(scan.city ?? '')
  return city && key !== city && key.endsWith(city) ? key.slice(0, -city.length) : key
}

/** "PinkPanorama" on the homepage of the "PinkPanorama Filmfestival 2026": the header, not a screening. */
function festivalHeader(event: JsonLdEvent, scan: FestivalScan): boolean {
  // A film can carry the festival's name ("Pride" at a Pride Film Festival): it has a time or its own page.
  if (/T(?!00:00)/i.test(event.start)) return false
  const page = (raw: string) => {
    try { const url = new URL(raw); return host(url) + url.pathname.replace(/\/+$/, '') } catch { return null }
  }
  if (page(event.url) === null || page(event.url) !== page(scan.website)) return false
  const key = festivalKey(event.title, scan)
  // A whole header line as the title: "PinkPanorama vom 18. – 21. November 25 years of queer cinema ...".
  const withDates = /\b\d{1,2}\.?\s*(?:[–—-]|bis(?:\s+zum)?)\s*\d{1,2}\.?\s+\p{L}{3,}/iu.test(event.title)
  return [scan.name, scan.edition_title].map((name) => festivalKey(name, scan))
    .some((name) => name.length >= 3 && (name === key || (withDates && key.includes(name))))
}

/** Missing clocks/zones stay missing; only publisher-supplied ISO dates qualify. */
export function programmeReject(event: JsonLdEvent, scan: FestivalScan): string | null {
  if (event.title.trim().length < 3) return 'invalid_title'
  if (/EventCancelled$/i.test(event.status ?? '')) return 'cancelled'
  if (event.online) return 'online_event'
  if (/queerfilm\.de$/.test(new URL(scan.website).hostname) && event.venueName) {
    if (scan.city === 'Bremen' && /Bremerhaven/i.test(event.venueName)) return 'other_festival_city'
    if (scan.city === 'Bremerhaven' && /CITY 46 Bremen/i.test(event.venueName)) return 'other_festival_city'
  }
  for (const date of [event.start, event.end].filter(Boolean) as string[]) {
    if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i.test(date) || !Number.isFinite(Date.parse(date))) return 'invalid_date_or_timezone'
  }
  const start = Date.parse(event.start), end = Date.parse(event.end ?? event.start)
  const editionFrom=Date.parse(scan.start_date),editionUntil=Date.parse(scan.end_date)
  const boundary=(instant:number,followingDay=false)=>{
    // Catalogue calendar dates use UTC midnight; their actual boundary is local midnight.
    const zone=scan.timezone??'UTC'
    const local=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(instant))
    const date=instant%86400000===0?new Date(instant).toISOString().slice(0,10):local.endsWith('00:00:00')?local.slice(0,10):null
    if(!date)return instant
    const day=new Date(Date.parse(`${date}T00:00:00Z`)+(followingDay?86400000:0)).toISOString().slice(0,10)
    return Date.parse(localDateTime(day,'00:00',zone))
  }
  let from:number,until:number
  try {from=boundary(editionFrom)-14*86400000;until=boundary(editionUntil,true)}
  catch {return 'invalid_edition_boundary'}
  if (end < start || start < from || end > until + 6 * 3600000) return 'outside_edition'
  if (nameKey(event.title) === nameKey(scan.name) || nameKey(event.title) === nameKey(scan.edition_title)
    || festivalHeader(event, scan)) return 'umbrella'
  // An event occupying the whole festival is another umbrella, not a programme item.
  if (editionUntil - editionFrom > 86400000 && end - start >= (editionUntil - editionFrom) * 0.8) return 'umbrella_span'
  try { programmeRoot(event.url, scan) } catch { return 'external_event' }
  return null
}

export function programmeSourceId(event: JsonLdEvent, scan: FestivalScan): string {
  // Title is necessary: one programme page/feed may publish many simultaneous events.
  const sourceKey=(event as JsonLdEvent & {sourceKey?:string}).sourceKey
  return sourceKey ? `${scan.edition_id}|native|${sourceKey}` : `${scan.edition_id}|${event.url}|${event.start}|${nameKey(event.title)}|${nameKey(event.venueName ?? '')}`
}

export function programmeText(html: string, maxChars = 18000): string {
  return decodeEntities(html.replace(/<(script|style|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, maxChars)
}

/** Text extraction cannot invent a year or clock: require a complete date in the evidence. */
export function evidenceDate(text: string): string | null {
  // "18. – 21. November" and "18. bis 21. November" are the festival's dates, not one event's.
  if (/\d\.?\s*[–—-]\s*\d|\bto\b|\d\.?\s*bis\s+(?:zum\s+)?\d{1,2}\.(?!\d)/i.test(text.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, ''))) return null
  const german = /\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/.exec(text)
  if(german) { const value=`${german[3]}-${german[2].padStart(2,'0')}-${german[1].padStart(2,'0')}`; return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value ? value : null }
  const localMonth=/\b(\d{1,2})\.?\s+(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+(20\d{2})\b/i.exec(text)
  if(localMonth) {
    const months=['januar','februar','märz','april','mai','juni','juli','august','september','oktober','november','dezember']
    const value=`${localMonth[3]}-${String(months.indexOf(localMonth[2].toLowerCase())+1).padStart(2,'0')}-${localMonth[1].padStart(2,'0')}`
    return Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?value:null
  }
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text)
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december']
  const named = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(20\d{2})\b/i.exec(text)
  const us = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(20\d{2})\b/i.exec(text)
  const month = named?.[2] ?? us?.[1]
  const value = iso ? iso[0] : month
    ? `${named?.[3] ?? us?.[3]}-${String(months.findIndex((m) => m.startsWith(month.toLowerCase())) + 1).padStart(2, '0')}-${String(named?.[1] ?? us?.[2]).padStart(2, '0')}`
    : null
  return value && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value ? value : null
}

export function evidenceEvents(value: unknown, text: string, url: string, timezone?: string | null): JsonLdEvent[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 30).flatMap((row) => {
    if (!row || typeof row !== 'object') return []
    const title = typeof row.title === 'string' ? row.title.trim() : ''
    const dateText = typeof row.date_text === 'string' ? row.date_text.trim() : ''
    if (title.length < 3 || dateText.length < 8 || !text.includes(title) || !text.includes(dateText)) return []
    let start = evidenceDate(dateText)
    if (!start) return []
    const clock = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:Uhr|h|am|pm)?\b/.exec(dateText.replace(/\b\d{1,2}\.\d{1,2}\.20\d{2}\b/g,''))
    if(clock && timezone && !/\d\s*(?:am|pm)\b/i.test(dateText)) { try {start=localDateTime(start,`${clock[1].padStart(2,'0')}:${clock[2]}`,timezone)} catch{return []} }
    const venueName = typeof row.venue === 'string' && text.includes(row.venue) ? row.venue : null
    return [{ title, start, end: null, description: dateText, url, image: null, venueName,
      street: null, city: null, country: null, region: null, postal: null, lat: null, lng: null, online: false }]
  })
}

/** Only a named official structured festival announcement can open a new edition. */
export function futureEdition(event: JsonLdEvent, scan: FestivalScan, now=Date.now()): boolean {
  if(nameKey(event.title)!==nameKey(scan.name) && nameKey(event.title)!==nameKey(scan.edition_title))return false
  const start=Date.parse(event.start),end=Date.parse(event.end??event.start)
  if(start<=now || start<=Date.parse(scan.end_date) || end-start>62*86400000)return false
  const reason=programmeReject(event,{...scan,name:'__unrelated__',edition_title:'__unrelated__',start_date:event.start,end_date:event.end??event.start})
  return reason===null||reason==='umbrella_span'
}
