/**
 * Mirror of `public.listing_source_hosts`, the registry the Postgres
 * `sanitize_website_field` trigger reads (migration
 * 99991797690238_listing_source_url_guard, plus later rows). Drift-tested
 * against every migration that inserts into the registry.
 *
 * The trigger silently NULLs a website that points at a listing site an
 * entity was scraped from (gaycities, agendaq, qcal, …) instead of the
 * entity's own page. We mirror the rule client-side so inline edits fail
 * loudly instead of vanishing.
 *
 * Kinds: `listing` is removed everywhere; `booking` is removed (a venue's
 * value moves to booking_url); `ticketing` is allowed on events and
 * festivals only.
 */

export type ListingKind = 'listing' | 'booking' | 'ticketing';

export const LISTING_SOURCE_HOSTS: ReadonlyArray<{
  host: string;
  path: string;
  kind: ListingKind;
}> = [
  { host: 'gaycities.com', path: '', kind: 'listing' },
  { host: 'agendaq.fr', path: '', kind: 'listing' },
  { host: 'qcal.app', path: '', kind: 'listing' },
  { host: 'queer-kalender.nl', path: '', kind: 'listing' },
  { host: 'display-magazin.ch', path: '', kind: 'listing' },
  { host: 'outxout.com', path: '', kind: 'listing' },
  { host: 'gayout.com', path: '', kind: 'listing' },
  { host: 'kompass.lgbt', path: '', kind: 'listing' },
  { host: 'siegessaeule.de', path: '', kind: 'listing' },
  { host: 'gay.ch', path: '', kind: 'listing' },
  { host: 'may17.org', path: '', kind: 'listing' },
  { host: 'patroc.com', path: '', kind: 'listing' },
  { host: 'travelgay.com', path: '', kind: 'listing' },
  { host: 'web.archive.org', path: '', kind: 'listing' },
  { host: 'gaytravel4u.com', path: '', kind: 'listing' },
  { host: 'gaytravel4u.de', path: '', kind: 'listing' },
  { host: 'spartacus.gayguide.travel', path: '', kind: 'listing' },
  { host: 'wikipedia.org', path: '', kind: 'listing' },
  { host: 'wikidata.org', path: '', kind: 'listing' },
  { host: 'wikimedia.org', path: '', kind: 'listing' },
  { host: 'tripadvisor.com', path: '', kind: 'listing' },
  { host: 'tripadvisor.es', path: '', kind: 'listing' },
  { host: 'tripadvisor.de', path: '', kind: 'listing' },
  { host: 'tripadvisor.co.uk', path: '', kind: 'listing' },
  { host: 'tripadvisor.fr', path: '', kind: 'listing' },
  { host: 'tripadvisor.it', path: '', kind: 'listing' },
  { host: 'yelp.com', path: '', kind: 'listing' },
  { host: 'foursquare.com', path: '', kind: 'listing' },
  { host: 'maps.google.com', path: '', kind: 'listing' },
  { host: 'google.com', path: '/maps', kind: 'listing' },
  { host: 'goo.gl', path: '/maps', kind: 'listing' },
  { host: 'maps.app.goo.gl', path: '', kind: 'listing' },
  { host: 'xhamster.com', path: '', kind: 'listing' },
  { host: 'pornhub.com', path: '', kind: 'listing' },
  { host: 'pinkuk.com', path: '/events/', kind: 'listing' },
  { host: 'misterbandb.com', path: '', kind: 'booking' },
  { host: 'eventbrite.com', path: '', kind: 'ticketing' },
  { host: 'eventbrite.co.uk', path: '', kind: 'ticketing' },
  { host: 'eventbrite.de', path: '', kind: 'ticketing' },
  { host: 'eventfrog.ch', path: '', kind: 'ticketing' },
];

const TABLES_WITH_SANITIZER = new Set([
  'events',
  'venues',
  'organizations',
  'hotels',
  'marketplace_listings',
  'personalities',
  'queer_villages',
  'festivals',
]);

const TICKETING_ALLOWED = new Set(['events', 'festivals']);

function hostAndPath(url: string): { host: string; path: string } | null {
  const m = url
    .trim()
    .toLowerCase()
    .match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@?#]*@)?([^/?#:]+)(?::\d+)?(\/[^?#]*)?/);
  if (!m) return null;
  return { host: m[1].replace(/^www\./, ''), path: m[2] ?? '/' };
}

/** Returns the matched blocked host, or null if the URL is allowed on this table. */
export function matchBlockedDomain(url: string, table: string): string | null {
  if (!url || !TABLES_WITH_SANITIZER.has(table)) return null;
  const parsed = hostAndPath(url);
  if (!parsed) return null;
  for (const entry of LISTING_SOURCE_HOSTS) {
    if (entry.kind === 'ticketing' && TICKETING_ALLOWED.has(table)) continue;
    const hostHit = parsed.host === entry.host || parsed.host.endsWith(`.${entry.host}`);
    if (hostHit && (!entry.path || parsed.path.startsWith(entry.path))) return entry.host;
  }
  return null;
}

/** Tables and field names that the trigger watches. */
export function isWebsiteField(table: string, field: string): boolean {
  if (table === 'personalities') return field === 'website_url' || field === 'profile_url';
  if (table === 'events' && field === 'ticket_url') return true;
  return TABLES_WITH_SANITIZER.has(table) && field === 'website';
}
