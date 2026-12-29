/** A fixed public cinema, not arbitrary publisher-supplied URLs. */
export const CAMEO_PROGRAMME = 'https://kinocameo.ch/spielplan'
export const CAMEO_POLICY = 'display_cameo_programme:v1'
type Row = Record<string, unknown>
const row = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {}
export const cameoTitle = (v: unknown) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
export const cameoTicket = (v: unknown) => typeof v === 'string' && /^https:\/\/www\.advance-ticket\.ch\/omniticket\/kinocameo\/[0-9]+$/.test(v.trim()) ? v.trim() : null
export function cameoScope(source: unknown, raw: Row, normalized: Row = {}): boolean {
  if (source !== 'display-magazin') return false
  const v = row(raw.venue), loc = row(normalized.location)
  return (raw.kultur_art === 'kino' && v.venue === 'Kino Cameo' && v.city === 'Winterthur' && !!cameoTicket(raw.tickets)) ||
    (normalized.event_type === 'film' && normalized.venue_name === 'Kino Cameo' && loc.city === 'Winterthur' && !!cameoTicket(normalized.ticket_url))
}
/** An exact already-established source subject conflict, not a title similarity rule. */
export const cameoKnownSynopsisConflict = (raw: Row) =>
  String(raw.id) === '27017' && raw.title === 'We Are All Strangers' &&
  typeof raw.description === 'string' && /Andrew Haigh/i.test(raw.description)

export function cameoIdentityHeld(source: unknown, raw: Row, normalized: Row): boolean {
  if (!cameoScope(source, raw, normalized)) return false
  const v = row(raw.venue), loc = row(normalized.location), session = row(raw.source_session)
  const proof = row(raw.cameo_programme), meta = row(row(normalized.metadata).cameo_programme)
  const evidence = row(proof.row)
  const ticket = cameoTicket(raw.tickets)
  if (raw.kultur_art !== 'kino' || v.venue !== 'Kino Cameo' || v.city !== 'Winterthur' ||
    !ticket || normalized.event_type !== 'film' || normalized.venue_name !== 'Kino Cameo' || loc.city !== 'Winterthur' ||
    normalized.ticket_url !== ticket || loc.timezone !== 'Europe/Zurich' || cameoKnownSynopsisConflict(raw) ||
    proof.policy !== CAMEO_POLICY || proof.status !== 'verified' || proof.source_url !== CAMEO_PROGRAMME ||
    JSON.stringify(proof) !== JSON.stringify(meta) || !/^\/film\/[a-z0-9-]+$/.test(String(evidence.film_path ?? '')) ||
    evidence.ticket !== ticket || !cameoTitle(raw.title) || cameoTitle(evidence.title) !== cameoTitle(raw.title) ||
    cameoTitle(normalized.title ?? normalized.name) !== cameoTitle(raw.title) ||
    session.venue !== 'Kino Cameo' || session.city !== 'Winterthur' ||
    session.date !== evidence.date || session.start !== evidence.time ||
    raw.start_date !== `${evidence.date} ${evidence.time}:00`) return true
  const start = normalized.start_date
  if (typeof start !== 'string' || !/Z$|[+-]\d{2}:\d{2}$/.test(start) || !Number.isFinite(Date.parse(start))) return true
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone:'Europe/Zurich', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
  }).formatToParts(new Date(start)).map(p => [p.type,p.value]))
  return `${parts.year}-${parts.month}-${parts.day}` !== evidence.date || `${parts.hour}:${parts.minute}` !== evidence.time || parts.second !== '00' || new Date(start).getUTCMilliseconds() !== 0
}
