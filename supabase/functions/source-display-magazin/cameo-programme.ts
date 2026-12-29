import { CAMEO_PROGRAMME, CAMEO_POLICY, cameoScope, cameoTicket, cameoTitle, cameoKnownSynopsisConflict } from '../_shared/display-cameo-identity.ts'
import { decodeEntities } from '../_shared/html-entities.ts'
type Row = Record<string, unknown>
type Screening = { film_path: string; title: string; date: string; time: string; ticket: string }
const MAX_BYTES = 512 * 1024

/** Programme markup: date/time DISPLAYED by the cinema are local; Drupal's
 * two datetime attributes are not a reliable UTC binding. One unique row,
 * with four exact cells, is the only positive evidence. */
export function parseCameoProgramme(html: string): Map<string, Screening | null> {
  const out = new Map<string, Screening | null>()
  const clean = html.replace(/<!--[\s\S]*?-->|<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
  const view = clean.indexOf('view-film-screenings-all')
  if (view < 0 || clean.length > MAX_BYTES) return out
  const table = /<table\b[^>]*>([\s\S]*?)<\/table>/i.exec(clean.slice(view))?.[1]
  if (!table) return out
  const anchor = /<a\s+href="(https:\/\/www\.advance-ticket\.ch\/omniticket\/kinocameo\/[0-9]+)"[^>]*>/g
  const counts = new Map<string, number>()
  for (const m of table.matchAll(anchor)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1)
  const tr = /<tr\s+class="\s*(?:week-top\s+)?views-field-row\s*"\s*>([\s\S]*?)<\/tr>/g
  for (const m of table.matchAll(tr)) {
    const cells = [...m[1].matchAll(/<td\s+class="([^"]+)"\s*>\s*([\s\S]*?)\s*<\/td>/g)]
    if (cells.length !== 4 || !cells[0][1].split(' ').includes('views-field-title') ||
      !cells[1][1].split(' ').includes('views-field-screening-date') ||
      !cells[2][1].split(' ').includes('views-field-screening-date-1') ||
      !cells[3][1].split(' ').includes('views-field-reservation-url__uri')) continue
    const film = /^<a\s+href="(\/film\/[a-z0-9-]+)"\s*>([^<>]+)<\/a>$/.exec(cells[0][2])
    const day = /^<time\s+datetime="[^"]+"\s*>(?:Mo|Di|Mi|Do|Fr|Sa|So) (\d{2})\.(\d{2})\.(\d{2})<\/time>$/.exec(cells[1][2])
    const clock = /^<time\s+datetime="[^"]+"\s*>((?:[01]\d|2[0-3]):[0-5]\d)<\/time>$/.exec(cells[2][2])
    const booking = /^<a\s+href="([^"]+)"(?:\s+target="_blank")?\s*>Ticket<\/a>$/.exec(cells[3][2])
    const ticket = cameoTicket(booking?.[1])
    if (!film || !day || !clock || !ticket || counts.get(ticket) !== 1) continue
    const date = `20${day[3]}-${day[2]}-${day[1]}`
    const parsed = new Date(date+'T00:00:00Z')
    const title = cameoTitle(decodeEntities(film[2]))
    if (!title || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) continue
    if (out.has(ticket)) out.set(ticket,null)
    else out.set(ticket,{film_path:film[1],title,date,time:clock[1],ticket})
  }
  return out
}
export async function loadCameoProgramme(fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetcher(CAMEO_PROGRAMME, { redirect:'error', signal:AbortSignal.timeout(5000),
      headers:{Accept:'text/html','User-Agent':'QueerGuideBot/1.0 (+https://queer.guide)'} })
    if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '') ||
      Number(response.headers.get('content-length')) > MAX_BYTES || !response.body) {
      await response.body?.cancel(); return null
    }
    const reader = response.body.getReader(), decoder = new TextDecoder()
    let size = 0, html = ''
    try {
      for (;;) { const {done,value}=await reader.read(); if(done) return html+decoder.decode()
        size+=value.byteLength; if(size>MAX_BYTES)return null; html+=decoder.decode(value,{stream:true}) }
    } finally { await reader.cancel().catch(()=>{}); reader.releaseLock() }
  } catch { return null }
}
export async function verifyCameoSessions<T extends {data:Row}>(items: T[], load=loadCameoProgramme): Promise<T[]> {
  if (!items.some(x=>cameoScope('display-magazin',x.data))) return items
  let html: string | null = null
  try { html=await load() } catch { /* Unavailable is never positive proof. */ }
  const receipts = html ? parseCameoProgramme(html) : new Map<string, Screening|null>()
  return items.map(item=>{
    const raw=item.data
    if(!cameoScope('display-magazin',raw))return item
    const matched=receipts.get(cameoTicket(raw.tickets)!)
    const status=cameoKnownSynopsisConflict(raw) ? 'synopsis_conflict' : !matched ? 'unverified' :
      cameoTitle(raw.title)===cameoTitle(matched.title) && raw.start_date===`${matched.date} ${matched.time}:00` ? 'verified' : 'contradicted'
    return {...item,data:{...raw,cameo_programme:{policy:CAMEO_POLICY,source_url:CAMEO_PROGRAMME,status,...(matched?{row:matched}:{})}}}
  })
}
