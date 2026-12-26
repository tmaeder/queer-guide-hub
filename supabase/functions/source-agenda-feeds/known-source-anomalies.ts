import type { AgendaEvent, AgendaFeed } from '../_shared/agenda-feeds.ts'

// Agenda 360°'s H2O swim instances are short evening sessions, but the
// publisher emitted individual dated URLs with a 289-day end.  Do not refresh
// or publish this demonstrably malformed source shape. Keep existing source
// and staging evidence, and accept corrected short instances when supplied.
// See https://h2o-geneve.ch/#entrainements and
// https://360.ch/agenda/natation-avec-h2o-geneve-2-2/2027-03-12/.
export function knownSourceAnomaly(feed: AgendaFeed, e: AgendaEvent): string | undefined {
  if (
    feed.slug !== '360-ch' || feed.adapter !== 'tribe' ||
    e.origin !== 'tribe' || e.title !== 'Natation avec H2O Genève' ||
    e.venueName !== 'Piscine du Lignon' || e.timezone !== 'Europe/Zurich' ||
    !e.url || !e.end
  ) return undefined

  let source: URL
  try {
    source = new URL(e.url)
  } catch {
    return undefined
  }
  if (
    source.protocol !== 'https:' || !['360.ch', 'www.360.ch'].includes(source.hostname) ||
    !/^\/agenda\/natation-avec-h2o-geneve-2-2\/\d{4}-\d{2}-\d{2}\/?$/.test(source.pathname)
  ) return undefined

  const duration = Date.parse(e.end) - Date.parse(e.start)
  if (Number.isFinite(duration) && duration > 86_400_000) return 'h2o_swim_instance_duration'
  return undefined
}
