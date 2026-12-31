/**
 * Standalone landing pages served directly by the Pages Function (bypassing
 * the SPA shell entirely). Used for URL spaces that don't have SPA routes:
 *
 *   /spaces/:tag       — identity-filtered venue lists
 *   /pride/:year       — global Pride hub for a given year
 *   /pride/:year/:city — Pride events in a specific city
 *
 * These responses are full HTML documents — no JS, no SPA hydration. That
 * avoids the cloaking risk of having Googlebot see content that the SPA
 * would render as 404 for human users. Every link on these pages is a
 * regular <a href> to a real SPA route.
 */
import { fetchRows, type Env } from './sitemap';
import { DirectoryUnavailable } from './directoryVisibility';
import { SITE_ORIGIN, DEFAULT_OG_IMAGE } from './routeMeta';
import { eventBoundCalendarDay, formatExpectedMonth } from '../../src/lib/eventDatePrecision';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeJsonLd = (s: string) =>
  s.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

const renderLd = (obj: unknown) =>
  `<script type="application/ld+json">${escapeJsonLd(JSON.stringify(obj))}</script>`;

// Identity tags are mapped to the venue tag/target_group values that exist
// in the DB. Add new keys here as the editorial scope grows.
const IDENTITY_TAGS: Record<string, { label: string; description: string; tagFilter: string }> = {
  'trans-friendly': {
    label: 'trans-friendly',
    description:
      'LGBTQ+ venues that are explicitly welcoming and safe for trans, non-binary, and gender-diverse people.',
    tagFilter: 'trans-friendly',
  },
  lesbian: {
    label: 'lesbian',
    description: 'Lesbian-led, lesbian-focused, and explicitly lesbian-friendly LGBTQ+ venues.',
    tagFilter: 'lesbian',
  },
  'non-binary-friendly': {
    label: 'non-binary friendly',
    description:
      'LGBTQ+ venues that explicitly welcome non-binary and gender-non-conforming people.',
    tagFilter: 'non-binary-friendly',
  },
  'bipoc-led': {
    label: 'BIPOC-led',
    description:
      'LGBTQ+ venues led by Black, Indigenous, and people of color — community spaces founded and run by queer BIPOC.',
    tagFilter: 'bipoc-led',
  },
  sober: {
    label: 'sober',
    description: 'LGBTQ+ venues that center sober and substance-free queer life.',
    tagFilter: 'sober',
  },
};

const PRIDE_YEAR_MIN = 2024;

/**
 * The newest Pride year that may be published — DERIVED, never a literal.
 *
 * It was a hardcoded 2030 until 2026-09-10, which put four years of URLs into
 * the sitemap for which the corpus holds ZERO pride events. Measured that day:
 * 2024 had 96, 2025 62, 2026 197 and 2027 128 — and 2028, 2029 and 2030 had
 * none at all. A literal ceiling also rots silently in the other direction: it
 * has to be edited by hand every year or the site stops publishing the year it
 * is actually in.
 *
 * current + 1 is the honest window: next year's Pride dates are announced well
 * in advance, anything beyond that is speculation. Evaluated per request rather
 * than at module scope so a long-lived isolate cannot pin the value across a
 * new year.
 */
function prideYearMax(): number {
  return new Date().getUTCFullYear() + 1;
}

/**
 * Regional buckets for /pride/:year/region/:slug landing pages. Maps a slug
 * (lowercase, kebab) to a human-readable continent name and the ISO2 country
 * codes that roll up into it. Mirrors the CONTINENT_MAP in
 * src/components/pride/PrideFilterRail.tsx — keep in sync when adding new
 * countries to the seed.
 */
const PRIDE_REGIONS: Record<string, { name: string; countries: string[] }> = {
  europe: {
    name: 'Europe',
    countries: [
      'DE',
      'GB',
      'FR',
      'ES',
      'NL',
      'SE',
      'DK',
      'NO',
      'FI',
      'IT',
      'PT',
      'AT',
      'CH',
      'BE',
      'CZ',
      'PL',
      'HU',
      'GR',
      'IE',
      'IS',
      'EE',
      'LV',
      'LT',
      'RO',
      'BG',
      'SI',
      'HR',
      'BA',
      'RS',
      'SK',
      'GE',
      'TR',
    ],
  },
  americas: {
    name: 'Americas',
    countries: ['US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY'],
  },
  asia: {
    name: 'Asia',
    countries: ['IL', 'JP', 'TW', 'TH', 'HK', 'KR', 'SG', 'PH', 'VN'],
  },
  oceania: {
    name: 'Oceania',
    countries: ['AU', 'NZ'],
  },
  africa: {
    name: 'Africa',
    countries: ['ZA'],
  },
};

// P1.3 — content-quality gates. Below the threshold the landing still
// renders (so the URL doesn't 404), but emits noindex so Google doesn't
// surface thin pages and the sitemap (sitemap-landings.xml.ts) drops
// them. Auto-promote once the row count crosses the bar.
export const MIN_LANDING_VENUES = 6;
export const MIN_LANDING_EVENTS = 3;

/**
 * Which Pride events these pages and sitemap-landings may count and list.
 * - safety_gated: never surface high-risk-country events to crawlers (the
 *   service-role fetch bypasses RLS).
 * - duplicate_of_id: a merged event is a redirect to the surviving one. Listing
 *   it showed one parade several times, each with its own date.
 */
export const PUBLIC_PRIDE_FILTER =
  'event_type=eq.pride&safety_gated=eq.false&duplicate_of_id=is.null&status=not.in.(cancelled,unconfirmed)';

/**
 * Row ceiling for pages that print totals; fetchRows pages up to it. The year
 * page stopped at 200 of 908 events for 2027 and the Americas page at 300 of
 * 340, so both published wrong counts. Same value as sitemap-landings.
 */
const MAX_PRIDE_ROWS = 5000;

const layoutHtml = ({
  title,
  description,
  canonical,
  ogImage,
  jsonLd,
  bodyHtml,
  noindex = false,
  locale = 'en',
}: {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  jsonLd: string;
  bodyHtml: string;
  noindex?: boolean;
  locale?: string;
}) => `<!DOCTYPE html>
<html lang="${escape(locale)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${escape(canonical)}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Queer Guide">
<meta property="og:url" content="${escape(canonical)}">
<meta property="og:image" content="${escape(ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@queerguide">
<meta name="twitter:title" content="${escape(title)}">
<meta name="twitter:description" content="${escape(description)}">
<meta name="twitter:image" content="${escape(ogImage)}">
<link rel="manifest" href="/manifest.json">
<link rel="icon" type="image/png" href="/icons/icon-48.png">
<style>
:root{--fg:#0a0a0a;--muted:#555;--accent:#b60d3d;--bg:#fff}
@media (prefers-color-scheme:dark){:root{--fg:#f5f5f5;--muted:#aaa;--accent:#ff7386;--bg:#0a0a0a}}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif;color:var(--fg);background:var(--bg);line-height:1.55;font-size:17px}
header,main,footer{max-width:780px;margin:0 auto;padding:1.5rem}
header{border-bottom:1px solid color-mix(in srgb,var(--fg) 12%,transparent)}
h1{font-size:2rem;line-height:1.2;margin:0 0 1rem}
h2{font-size:1.25rem;margin:2rem 0 0.75rem}
a{color:var(--accent);text-decoration:none}
a:hover{opacity:.85}
ul{padding-left:1.25rem}
li{margin-bottom:0.4rem}
.muted{color:var(--muted)}
.brand{font-weight:700;color:var(--fg)}
nav.crumbs a{color:var(--muted);font-size:0.9rem}
.card{padding:1rem;margin:0.5rem 0;border-bottom:1px solid color-mix(in srgb,var(--fg) 8%,transparent)}
.card h3{margin:0 0 0.25rem;font-size:1.05rem}
.card .meta{font-size:0.9rem;color:var(--muted)}
footer{font-size:0.9rem;color:var(--muted);margin-top:2rem}
</style>
${jsonLd}
</head>
<body>
<header>
<a class="brand" href="/">Queer Guide</a>
</header>
<main>
${bodyHtml}
</main>
<footer>
<p>This is an editorial landing page on <a href="/">Queer Guide</a>. Browse <a href="/venues">all venues</a>, <a href="/events">events</a>, <a href="/travel">travel guides</a>, or <a href="/news">curated news</a>.</p>
</footer>
</body>
</html>`;

// Identity / spaces

export async function identityLandingVenues(env: Env, tag: string, limit = 100) {
  const meta = IDENTITY_TAGS[tag];
  if (!meta) return [];

  return fetchRows(
    env,
    'venues',
    'name,slug,city,country,venue_subtype,foursquare_rating',
    // Safety layer — exclude high-risk-country venues from the prerendered
    // facet landing list/JSON-LD (service-role fetch bypasses RLS).
    `tags=cs.{${meta.tagFilter}}&safety_gated=eq.false&closed_at=is.null&duplicate_of_id=is.null&review_status=neq.archived&order=foursquare_rating.desc.nullslast`,
    limit,
  );
}

async function identityLanding(env: Env, tag: string): Promise<Response | null> {
  const meta = IDENTITY_TAGS[tag];
  if (!meta) return null;

  const venues = await identityLandingVenues(env, tag);

  const basePath = `/spaces/${tag}`;
  const canonical = `${SITE_ORIGIN}${basePath}`;
  const title = `${meta.label.charAt(0).toUpperCase() + meta.label.slice(1)} LGBTQ+ venues | Queer Guide`;

  const venuesHtml = venues.length
    ? venues
        .filter((v) => typeof v.slug === 'string')
        .map((v) => {
          const name = escape(String(v.name ?? ''));
          const slug = escape(String(v.slug));
          const city = v.city
            ? ` · ${escape(String(v.city))}${v.country ? ', ' + escape(String(v.country)) : ''}`
            : '';
          const subtype = v.venue_subtype ? ` · ${escape(String(v.venue_subtype))}` : '';
          return `<div class="card"><h3><a href="/venues/${slug}">${name}</a></h3><div class="meta">${city}${subtype}</div></div>`;
        })
        .join('\n')
    : '<p class="muted">We are still building this list. Check back soon, or browse <a href="/venues">all venues</a>.</p>';

  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: title,
    description: meta.description,
    numberOfItems: venues.length,
    itemListElement: venues
      .filter((v) => typeof v.slug === 'string')
      .slice(0, 25)
      .map((v, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${SITE_ORIGIN}/venues/${v.slug}`,
        name: v.name,
      })),
  };

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Queer Guide', item: SITE_ORIGIN },
      { '@type': 'ListItem', position: 2, name: 'Spaces', item: `${SITE_ORIGIN}/venues` },
      { '@type': 'ListItem', position: 3, name: meta.label },
    ],
  };

  // P1.3 — noindex thin landings (fewer than MIN_LANDING_VENUES rows).
  // The URL still resolves so existing inbound links don't break; we
  // just don't promote it to Google. Auto-promotes once the threshold
  // is crossed.
  const noindex = venues.length < MIN_LANDING_VENUES;

  const html = layoutHtml({
    title,
    description: meta.description,
    canonical,
    ogImage: DEFAULT_OG_IMAGE,
    jsonLd: renderLd(itemList) + '\n' + renderLd(breadcrumb),
    noindex,
    bodyHtml: `<nav class="crumbs"><a href="/">Home</a> · <a href="/venues">Venues</a> · ${escape(meta.label)}</nav>
<h1>${escape(meta.label.charAt(0).toUpperCase() + meta.label.slice(1))} LGBTQ+ venues</h1>
<p>${escape(meta.description)}</p>
<h2>Top venues</h2>
${venuesHtml}
<h2>Explore Queer Guide</h2>
<ul>
  <li><a href="/venues">All LGBTQ+ venues</a></li>
  <li><a href="/events">LGBTQ+ events</a></li>
  <li><a href="/travel">Country safety guide</a></li>
  <li><a href="/help">Crisis hotlines</a></li>
</ul>`,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      Vary: 'User-Agent',
    },
  });
}

// Pride hubs

/** Projected dates are estimates, not organiser-confirmed calendar days.
 * Keep the same UTC month/year label used by the public event view. */
function prideDateLabel(row: Record<string, unknown>): string {
  const start = typeof row.start_date === 'string' ? row.start_date : '';
  if (row.date_status === 'projected') {
    return start && !Number.isNaN(new Date(start).getTime())
      ? `Expected ${formatExpectedMonth(start, 'en')}`
      : 'Date not yet confirmed';
  }
  return eventBoundCalendarDay(
    {
      start_date: start,
      end_date: typeof row.end_date === 'string' ? row.end_date : null,
      timezone: typeof row.timezone === 'string' ? row.timezone : null,
      field_provenance: {
        start_date: { precision: row.start_precision },
        end_date: { precision: row.end_precision },
      },
    },
    'start_date',
  );
}

// Read only source precision, not the underlying evidence/provenance.
const PRIDE_DATE_FIELDS =
  'start_date,end_date,date_status,timezone,start_precision:field_provenance->start_date->>precision,end_precision:field_provenance->end_date->>precision';

function isValidPrideYear(s: string): number | null {
  const n = Number(s);
  if (!Number.isInteger(n) || n < PRIDE_YEAR_MIN || n > prideYearMax()) return null;
  return n;
}

async function prideYearLanding(env: Env, year: number): Promise<Response> {
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;

  const events = await fetchRows(
    env,
    'events',
    `title,slug,city,country,${PRIDE_DATE_FIELDS},cities(slug,name)`,
    `${PUBLIC_PRIDE_FILTER}&start_date=gte.${start}&start_date=lt.${end}&order=start_date.asc,id.asc`,
    MAX_PRIDE_ROWS,
  ).catch(() => []);

  const basePath = `/pride/${year}`;
  const canonical = `${SITE_ORIGIN}${basePath}`;
  const title = `Pride ${year} — global LGBTQ+ events | Queer Guide`;
  const description = `LGBTQ+ Pride events around the world for ${year}: dates, cities, and trusted local listings curated by Queer Guide.`;

  // Grouped by the linked city, not by the event's own text: the text has several
  // spellings per city, and a slug guessed from it 404s ("d-sseldorf").
  const byCity = new Map<string, { name: string; slug: string | null; count: number }>();
  for (const e of events) {
    const linked = e.cities as { slug?: unknown; name?: unknown } | null | undefined;
    const slug = typeof linked?.slug === 'string' ? linked.slug : null;
    const text = typeof e.city === 'string' && e.city ? e.city : 'Other';
    const name = slug && typeof linked?.name === 'string' ? linked.name : text;
    const key = slug ?? `text:${text.toLowerCase()}`;
    const entry = byCity.get(key) ?? { name, slug, count: 0 };
    entry.count += 1;
    byCity.set(key, entry);
  }

  const cityListHtml = byCity.size
    ? [...byCity.values()]
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'))
        .map(({ name, slug, count }) => {
          const label = slug
            ? `<a href="/pride/${year}/${escape(encodeURIComponent(slug))}">${escape(name)}</a>`
            : escape(name);
          return `<li>${label} — ${count} event${count === 1 ? '' : 's'}</li>`;
        })
        .join('\n')
    : '<li class="muted">We have no Pride events on file for this year yet.</li>';

  const eventListHtml = events
    .filter((e) => typeof e.slug === 'string')
    .slice(0, 25)
    .map((e) => {
      const name = escape(String(e.title ?? ''));
      const slug = escape(String(e.slug));
      const date = escape(prideDateLabel(e));
      const city = e.city ? ` · ${escape(String(e.city))}` : '';
      return `<div class="card"><h3><a href="/events/${slug}">${name}</a></h3><div class="meta">${date}${city}</div></div>`;
    })
    .join('\n');

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Queer Guide', item: SITE_ORIGIN },
      { '@type': 'ListItem', position: 2, name: 'Pride', item: `${SITE_ORIGIN}/pride/${year}` },
      { '@type': 'ListItem', position: 3, name: String(year) },
    ],
  };

  // P1.3 — Pride year hub is indexable as long as we have at least one
  // event on file for the year (otherwise the page is just the editorial
  // shell with no content).
  const noindex = events.length < MIN_LANDING_EVENTS;

  const html = layoutHtml({
    title,
    description,
    canonical,
    ogImage: DEFAULT_OG_IMAGE,
    jsonLd: renderLd(breadcrumb),
    noindex,
    bodyHtml: `<nav class="crumbs"><a href="/">Home</a> · <a href="/events">Events</a> · Pride ${year}</nav>
<h1>Pride ${year}</h1>
<p>${escape(description)}</p>
<h2>Pride by city (${byCity.size})</h2>
<ul>
  ${cityListHtml}
</ul>
${events.length ? `<h2>Featured Pride events</h2>\n${eventListHtml}` : ''}
<h2>Explore Queer Guide</h2>
<ul>
  <li><a href="/events">All LGBTQ+ events</a></li>
  <li><a href="/travel">Country safety guide</a></li>
  <li><a href="/places">Cities and queer villages</a></li>
</ul>`,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, max-age=120',
      Vary: 'User-Agent',
    },
  });
}

/**
 * P4.2 — WorldPride host-year hub. /pride/:year/world is reserved for the
 * worldwide WorldPride convergence (2026 = Washington DC, 2027 = Amsterdam,
 * etc). It's an editorial anchor page that pulls all Pride events for the
 * year regardless of host city, so the hub stays useful even before the
 * city pages have content.
 */
async function worldPrideLanding(env: Env, year: number): Promise<Response> {
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;
  const events = await fetchRows(
    env,
    'events',
    `title,slug,city,country,${PRIDE_DATE_FIELDS}`,
    `${PUBLIC_PRIDE_FILTER}&start_date=gte.${start}&start_date=lt.${end}&order=start_date.asc`,
    50,
  ).catch(() => []);

  const basePath = `/pride/${year}/world`;
  const canonical = `${SITE_ORIGIN}${basePath}`;
  const title = `WorldPride ${year} — global hub | Queer Guide`;
  const description = `WorldPride ${year} — the worldwide LGBTQ+ Pride convergence. Dates, host city, and curated global Pride events on Queer Guide.`;

  const eventsHtml = events.length
    ? events
        .filter((e) => typeof e.slug === 'string')
        .slice(0, 25)
        .map((e) => {
          const name = escape(String(e.title ?? ''));
          const slug = escape(String(e.slug));
          const date = escape(prideDateLabel(e));
          const city = e.city ? ` · ${escape(String(e.city))}` : '';
          return `<div class="card"><h3><a href="/events/${slug}">${name}</a></h3><div class="meta">${date}${city}</div></div>`;
        })
        .join('\n')
    : '<p class="muted">Detailed event listings will appear as they are confirmed.</p>';

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Queer Guide', item: SITE_ORIGIN },
      {
        '@type': 'ListItem',
        position: 2,
        name: `Pride ${year}`,
        item: `${SITE_ORIGIN}/pride/${year}`,
      },
      { '@type': 'ListItem', position: 3, name: 'WorldPride' },
    ],
  };

  const html = layoutHtml({
    title,
    description,
    canonical,
    ogImage: DEFAULT_OG_IMAGE,
    jsonLd: renderLd(breadcrumb),
    // The hub stays indexable even when the event list is light — it's
    // editorial anchor copy, not a thin listing.
    noindex: false,
    bodyHtml: `<nav class="crumbs"><a href="/">Home</a> · <a href="/pride/${year}">Pride ${year}</a> · WorldPride</nav>
<h1>WorldPride ${year}</h1>
<p>${escape(description)}</p>
<h2>Featured global Pride events</h2>
${eventsHtml}
<h2>Plan your trip</h2>
<ul>
  <li><a href="/travel">Country safety guide</a></li>
  <li><a href="/hotels">LGBTQ+ friendly hotels</a></li>
  <li><a href="/pride/${year}">All Pride events in ${year}</a></li>
</ul>`,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, max-age=120',
      Vary: 'User-Agent',
    },
  });
}

async function prideCityLanding(
  env: Env,
  year: number,
  citySlug: string,
): Promise<Response | null> {
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;

  // citySlug here is a slug-like string ("berlin", "san-francisco"). The
  // events table stores city as a free-text value, so we look it up via the
  // cities table to get the canonical name and id.
  const cityRows = await fetchRows(
    env,
    'cities',
    'id,name,slug',
    `slug=eq.${encodeURIComponent(citySlug)}`,
    1,
  ).catch(() => []);
  const cityRow = cityRows[0];
  if (!cityRow) return null;
  const cityId = typeof cityRow.id === 'string' ? cityRow.id : null;
  const cityName = typeof cityRow.name === 'string' ? cityRow.name : citySlug;
  if (!cityId) return null;

  const events = await fetchRows(
    env,
    'events',
    `title,slug,city,country,${PRIDE_DATE_FIELDS},address`,
    `${PUBLIC_PRIDE_FILTER}&city_id=eq.${cityId}&start_date=gte.${start}&start_date=lt.${end}&order=start_date.asc`,
    200,
  ).catch(() => []);

  const basePath = `/pride/${year}/${citySlug}`;
  const canonical = `${SITE_ORIGIN}${basePath}`;
  const title = `Pride ${year} in ${cityName} | Queer Guide`;
  const description = `Pride ${year} events, dates, and venues in ${cityName} — curated LGBTQ+ Pride guide on Queer Guide.`;

  const eventListHtml = events.length
    ? events
        .filter((e) => typeof e.slug === 'string')
        .map((e) => {
          const name = escape(String(e.title ?? ''));
          const slug = escape(String(e.slug));
          const date = escape(prideDateLabel(e));
          const addr = e.address ? ` · ${escape(String(e.address))}` : '';
          return `<div class="card"><h3><a href="/events/${slug}">${name}</a></h3><div class="meta">${date}${addr}</div></div>`;
        })
        .join('\n')
    : `<p class="muted">No Pride events on file for ${escape(cityName)} in ${year} yet.</p>`;

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Queer Guide', item: SITE_ORIGIN },
      {
        '@type': 'ListItem',
        position: 2,
        name: `Pride ${year}`,
        item: `${SITE_ORIGIN}/pride/${year}`,
      },
      { '@type': 'ListItem', position: 3, name: cityName },
    ],
  };

  // P1.3 — pride city pages need at least one event listed before they
  // earn an index slot. Below the threshold the URL still resolves but
  // emits noindex.
  const noindex = events.length < MIN_LANDING_EVENTS;

  const html = layoutHtml({
    title,
    description,
    canonical,
    ogImage: DEFAULT_OG_IMAGE,
    jsonLd: renderLd(breadcrumb),
    noindex,
    bodyHtml: `<nav class="crumbs"><a href="/">Home</a> · <a href="/pride/${year}">Pride ${year}</a> · ${escape(cityName)}</nav>
<h1>Pride ${year} in ${escape(cityName)}</h1>
<p>${escape(description)}</p>
${eventListHtml}
<h2>More about ${escape(cityName)}</h2>
<ul>
  <li><a href="/city/${escape(citySlug)}">LGBTQ+ guide to ${escape(cityName)}</a></li>
  <li><a href="/pride/${year}">Pride ${year} worldwide</a></li>
</ul>`,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, max-age=120',
      Vary: 'User-Agent',
    },
  });
}

/**
 * /pride/:year/region/:slug — continental hub. Bundles every pride that year
 * whose country ISO2 sits in the region's bucket. Falls back to noindex
 * (but still renders) when below MIN_LANDING_EVENTS.
 */
async function prideRegionLanding(
  env: Env,
  year: number,
  regionSlug: string,
): Promise<Response | null> {
  const region = PRIDE_REGIONS[regionSlug];
  if (!region) return null;

  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;
  const countryFilter = region.countries.map((c) => `"${c}"`).join(',');

  const events = await fetchRows(
    env,
    'events',
    `title,slug,city,country,${PRIDE_DATE_FIELDS},is_featured`,
    `${PUBLIC_PRIDE_FILTER}&country=in.(${countryFilter})&start_date=gte.${start}&start_date=lt.${end}&order=start_date.asc,id.asc`,
    MAX_PRIDE_ROWS,
  ).catch(() => []);

  const basePath = `/pride/${year}/region/${regionSlug}`;
  const canonical = `${SITE_ORIGIN}${basePath}`;
  const title = `Pride ${year} in ${region.name} | Queer Guide`;
  const description = `Every LGBTQ+ Pride event in ${region.name} for ${year} — dates, cities, and links to local listings, curated by Queer Guide.`;

  const byCountry = new Map<string, Array<Record<string, unknown>>>();
  for (const e of events) {
    const c = typeof e.country === 'string' ? e.country : 'Other';
    if (!byCountry.has(c)) byCountry.set(c, []);
    byCountry.get(c)!.push(e);
  }

  const countryListHtml = byCountry.size
    ? [...byCountry.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(
          ([cc, evs]) =>
            `<li><strong>${escape(cc)}</strong> — ${evs.length} event${evs.length === 1 ? '' : 's'}</li>`,
        )
        .join('\n')
    : '<li class="muted">We have no Pride events on file for this region yet.</li>';

  const featuredHtml = events
    .filter((e) => e.is_featured && typeof e.slug === 'string')
    .slice(0, 30)
    .map((e) => {
      const name = escape(String(e.title ?? ''));
      const slug = escape(String(e.slug));
      const date = escape(prideDateLabel(e));
      const city = e.city ? ` · ${escape(String(e.city))}` : '';
      return `<div class="card"><h3><a href="/events/${slug}">${name}</a></h3><div class="meta">${date}${city}</div></div>`;
    })
    .join('\n');

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Queer Guide', item: SITE_ORIGIN },
      {
        '@type': 'ListItem',
        position: 2,
        name: `Pride ${year}`,
        item: `${SITE_ORIGIN}/pride/${year}`,
      },
      { '@type': 'ListItem', position: 3, name: region.name },
    ],
  };

  const noindex = events.length < MIN_LANDING_EVENTS;

  const html = layoutHtml({
    title,
    description,
    canonical,
    ogImage: DEFAULT_OG_IMAGE,
    jsonLd: renderLd(breadcrumb),
    noindex,
    bodyHtml: `<nav class="crumbs"><a href="/">Home</a> · <a href="/pride/${year}">Pride ${year}</a> · ${escape(region.name)}</nav>
<h1>Pride ${year} in ${escape(region.name)}</h1>
<p>${escape(description)}</p>
<p><strong>${events.length}</strong> pride${events.length === 1 ? '' : 's'} across <strong>${byCountry.size}</strong> ${byCountry.size === 1 ? 'country' : 'countries'}.</p>
<h2>By country</h2>
<ul>
  ${countryListHtml}
</ul>
${featuredHtml ? `<h2>Featured prides</h2>\n${featuredHtml}` : ''}
<h2>Explore Queer Guide</h2>
<ul>
  <li><a href="/pride/${year}">All Pride events in ${year}</a></li>
  <li><a href="/pride/${year}/world">WorldPride ${year}</a></li>
  <li><a href="/travel">Country safety guide</a></li>
</ul>`,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, max-age=120',
      Vary: 'User-Agent',
    },
  });
}

// Dispatch

export async function resolveLandingRoute(env: Env, pathname: string): Promise<Response | null> {
  if (!env.SUPABASE_URL || (!env.SUPABASE_ANON_KEY && !env.SUPABASE_SERVICE_ROLE_KEY)) {
    if (/^\/spaces\/[^/?#]+\/?$/.test(pathname)) throw new DirectoryUnavailable();
    return null;
  }

  const spacesMatch = pathname.match(/^\/spaces\/([^/?#]+)\/?$/);
  if (spacesMatch) {
    return identityLanding(env, decodeURIComponent(spacesMatch[1]));
  }

  // /pride/:year/region/:slug must match BEFORE /pride/:year/:city because
  // "region" would otherwise look like a city slug.
  const prideRegionMatch = pathname.match(/^\/pride\/(\d+)\/region\/([^/?#]+)\/?$/);
  if (prideRegionMatch) {
    const year = isValidPrideYear(prideRegionMatch[1]);
    if (!year) return null;
    const slug = decodeURIComponent(prideRegionMatch[2]).toLowerCase();
    return prideRegionLanding(env, year, slug);
  }

  const prideCityMatch = pathname.match(/^\/pride\/(\d+)\/([^/?#]+)\/?$/);
  if (prideCityMatch) {
    const year = isValidPrideYear(prideCityMatch[1]);
    if (!year) return null;
    const slug = decodeURIComponent(prideCityMatch[2]);
    // P4.2 — reserved /pride/:year/world WorldPride hub.
    if (slug === 'world') return worldPrideLanding(env, year);
    return prideCityLanding(env, year, slug);
  }

  const prideYearMatch = pathname.match(/^\/pride\/(\d+)\/?$/);
  if (prideYearMatch) {
    const year = isValidPrideYear(prideYearMatch[1]);
    if (!year) return null;
    return prideYearLanding(env, year);
  }

  return null;
}

/**
 * True for a URL shape this module OWNS and the SPA has no route for:
 * `/pride/:year/:city` and `/pride/:year/region/:slug`.
 *
 * The middleware uses it to return a real 404 when resolveLandingRoute declines
 * one of these, instead of falling through to the SPA — which has routes for
 * `pride` and `pride/:year` but NOT for the two-segment forms, so it would
 * render its catch-all not-found at HTTP 200. A soft 404 is the worst answer
 * available here: these URLs were advertised in sitemap-landings.xml until
 * 2026-09-10 (618 speculative 2028-2030 city pages), so they are likely
 * indexed, and Google keeps a 200 while it drops a 404.
 *
 * Deliberately NOT matching `/pride` or `/pride/:year`: those ARE SPA routes
 * (src/routes.tsx), and 404ing them would delete two working pages.
 */
export function isOwnedLandingShape(pathname: string): boolean {
  return /^\/pride\/\d+\/[^/?#]+(\/[^/?#]+)?\/?$/.test(pathname);
}

export const IDENTITY_SLUGS = Object.keys(IDENTITY_TAGS);

/**
 * Publishable Pride years, PRIDE_YEAR_MIN..current+1.
 *
 * A function, not a frozen array: the ceiling is derived per call (see
 * prideYearMax) and a module-scope constant would freeze whatever year the
 * isolate booted in.
 */
export function prideYears(): number[] {
  const max = prideYearMax();
  return Array.from({ length: max - PRIDE_YEAR_MIN + 1 }, (_, i) => PRIDE_YEAR_MIN + i);
}

export const PRIDE_REGION_SLUGS = Object.keys(PRIDE_REGIONS);

/** Region slug → ISO2 country list, for sitemap-landings' indexability count. */
export function prideRegionCountries(slug: string): readonly string[] {
  return PRIDE_REGIONS[slug]?.countries ?? [];
}
