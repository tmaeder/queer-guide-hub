import { KNOWLEDGE_SECTIONS } from '../../src/config/knowledgeSections';
import { MARKETPLACE_DEPARTMENT_META, PUBLIC_CONTENT_LINKS } from '../../src/lib/seoMeta';
/**
 * Public introductory content shared by HTML, Markdown and the read-only API.
 *
 * The SPA shell ships an empty <div id="root"></div> — Googlebot's first-pass
 * indexer sees nothing. The middleware injects static introductions for every client and adds live
 * hub links for crawler user agents. React 18's createRoot() (used by
 * src/main.tsx) replaces children rather than hydrating, so when the bot
 * eventually does its JS-rendering pass, the SPA mounts cleanly over our
 * injected content with no hydration mismatch.
 *
 * Each entry: an H1, 1-3 paragraphs of intro copy, a short list of internal
 * links so the crawler has somewhere to go next. Routes not listed here fall
 * through to a generic template built from routeMeta.
 */

import { trimTrailingSlashes } from '../../src/lib/trimTrailingSlashes';
import {
  EQUALITY_SCORE_METHOD,
  EQUALITY_SCORE_RAW_MAX,
  EQUALITY_SCORE_START,
} from '../../src/lib/rights/equalityScoreMethod';
import { SECURITY_DETAILS, TECHNICAL_GROUPS } from '../../src/config/technicalPages';
import { STATIC_ROUTE_META } from './routeMeta';
import { EQUALITY_TIER_CUTOFFS, EQUALITY_TIER_LABEL } from '../../src/utils/equalityScore';

// One paragraph per group, built from the table the method page renders, so a
// crawler reads the same weights a person does.
const methodParagraphs = EQUALITY_SCORE_METHOD.map(
  (g) =>
    `${g.label}: ` +
    g.rows.map((r) => `${r.label} ${r.points > 0 ? '+' : '−'}${Math.abs(r.points)}`).join('; ') +
    '.',
);
const tierSummary = EQUALITY_TIER_CUTOFFS.map(
  ({ tier, min }, i) =>
    `${EQUALITY_TIER_LABEL[tier].toLowerCase()} ${min}–${i === 0 ? 100 : EQUALITY_TIER_CUTOFFS[i - 1].min - 1}`,
).join(', ');

export type RouteBody = {
  h1: string;
  paragraphs: string[];
  links?: { href: string; label: string }[];
};

const COMMON_FOOTER_LINKS = [
  { href: '/venues', label: 'Venues' },
  { href: '/events', label: 'Events' },
  { href: '/travel', label: 'Travel' },
  { href: '/news', label: 'News' },
  { href: '/tags', label: 'Knowledge' },
  { href: '/about', label: 'About' },
];

export const STATIC_ROUTE_BODY: Record<string, RouteBody> = {
  ...Object.fromEntries(
    Object.entries(MARKETPLACE_DEPARTMENT_META).map(([path, meta]) => [
      path,
      {
        h1: meta.title.split(' — ')[0],
        paragraphs: [meta.description],
        links: [
          { href: '/marketplace/categories', label: 'All departments' },
          { href: '/marketplace', label: 'Marketplace' },
        ],
      },
    ]),
  ),
  '/marketplace/categories': {
    h1: 'Shop LGBTQ+ products by category',
    paragraphs: [
      'Browse apparel, underwear, swimwear, jewelry, books, art, home, care and services. Visit each department to compare products and find the original seller.',
    ],
    links: Object.entries(MARKETPLACE_DEPARTMENT_META).map(([href, meta]) => ({
      href,
      label: meta.title.split(' — ')[0],
    })),
  },

  '/events/tours': {
    h1: 'Tours',
    paragraphs: [
      'LGBTQ+ group tours, guided excursions and travel guides. Compare departure dates, destinations, operators, audiences and published prices. Book directly with the operator.',
    ],
    links: [
      { href: '/travel', label: 'Travel' },
      { href: '/events/cruises', label: 'Queer cruises' },
      { href: '/events', label: 'Events' },
    ],
  },
  '/events/retreats': {
    h1: 'Retreats',
    paragraphs: [
      'LGBTQ+ yoga, wellness, nature and community retreats. Compare dates, places, hosts, audiences and published prices. Book directly with the host.',
    ],
    links: [
      { href: '/events/tours', label: 'Tours' },
      { href: '/events/cruises', label: 'Queer cruises' },
      { href: '/events', label: 'Events' },
    ],
  },
  '/technical': {
    h1: 'Technical pages',
    paragraphs: [
      'The API, open data, methods, standards and tools behind Queer Guide, in one place.',
      ...TECHNICAL_GROUPS.map(
        (g) => `${g.title}: ${g.links.map((l) => `${l.label} (${l.description})`).join('; ')}`,
      ),
      ...SECURITY_DETAILS.map((b) => `${b.title}: ${b.items.join(' ')}`),
    ],
    // Only pages with their own edge title: a link to a page that serves the
    // homepage title wastes the crawl (routeMetaContract.test.ts).
    links: TECHNICAL_GROUPS.flatMap((g) => g.links)
      .filter(({ href }) => STATIC_ROUTE_META[href])
      .map(({ href, label }) => ({ href, label })),
  },

  '/': {
    h1: 'Queer Guide — LGBTQ+ travel guide, venues and events',
    paragraphs: [
      "Queer Guide is an independent, community-led LGBTQ+ travel guide for LGBTQ+ people and allies. We map the venues, events, businesses, hotels, news and people that make up queer life around the world — and we vet them so you don't have to.",
      'Find a bar in a city you have never been to. Plan a trip to a country and check whether it is safe for you to visit. Catch up on a curated, ad-free LGBTQ+ news feed. Shop books, apparel and art made for the community. Browse community events near you. All in one place, all queer-owned, all without trackers selling your data.',
      'We are not a directory dump and we are not venture-backed. The platform is funded by donations and partnerships with aligned organizations, and the editorial decisions are made by queer people. If you spot something missing or wrong, you can submit edits and we will act on them quickly.',
    ],
    links: [
      { href: '/venues', label: 'Browse LGBTQ+ venues' },
      { href: '/events', label: 'Find events near you' },
      ...PUBLIC_CONTENT_LINKS,
      { href: '/about', label: 'About Queer Guide' },
      { href: '/docs', label: 'Queer Guide API documentation' },
      { href: '/mcp', label: 'Queer Guide MCP server' },
      { href: '/cli', label: 'Queer Guide CLI' },
      { href: 'https://github.com/tmaeder/queer-guide-hub', label: 'Official GitHub repository' },
      { href: '/pricing', label: 'Pricing and free public access' },
      { href: '/technical', label: 'Technical pages: API, open data and methods' },
      { href: '/openapi.json', label: 'OpenAPI specification' },
    ],
  },

  // This page renders client-side from RPCs, so without an entry here a crawler
  // sees an empty shell. Counts are stated as "over N" on purpose: the corpus
  // grows with every season and an exact figure baked into prose would rot.
  '/competitions': {
    h1: 'Queer competition records, by type',
    paragraphs: [
      'Every season of the Drag Race television franchises and every year of the queer title-contest circuit, in one dataset: over 30 competitions, more than 340 editions and over 1,800 entries covering fifty years of competitive drag and leather title history.',
      'The Drag Race side covers the US series and All Stars alongside the international franchises: UK, Canada, España, France, Down Under, Philippines, Thailand, Italia, Holland, Belgique, México, Brasil, Sverige and Germany. Each season lists its contestant count, episode count, air dates, network, the winner, every runner-up and Miss Congeniality, plus an episode-by-episode placement grid.',
      'The title-contest side covers International Mr. Leather, Miss Continental, Miss Gay America, Mr Gay World, Mr Gay Europe, Mister International Rubber, Miss International Queen, Miss Star International, Miss T World, Miss Fabulous Thailand and Mr. Gay India. Several of them predate the television by decades: Miss Gay America has run since 1973 and International Mr. Leather since 1979. Where a competitor already has a profile on Queer Guide, their entry links straight to it.',
      'Season, contestant and placement data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions/drag-series', label: 'Drag competition series' },
      { href: '/competitions/drag-kings', label: 'Drag king competitions' },
      { href: '/competitions/drag-pageants', label: 'Drag pageantry' },
      { href: '/competitions/trans-pageants', label: 'Transgender pageants' },
      { href: '/competitions/gay-titles', label: 'Gay titleholder contests' },
      { href: '/competitions/leather-titles', label: 'Leather and fetish titles' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  // The six type pages. Each renders client-side from an RPC, so without an
  // entry here a crawler sees an empty shell — the same reason the hub above
  // has one. Counts are "over N" on purpose: an exact figure baked into prose
  // rots with the next season.
  '/competitions/drag-series': {
    h1: 'Drag competition series, season by season',
    paragraphs: [
      'Over 30 drag competition television series and more than 110 seasons: the Drag Race franchises (US, All Stars, UK, Canada, Espana, France, Down Under, Philippines, Thailand, Italia, Holland, Belgique, Mexico, Brasil, Sverige, Germany) alongside the independent shows — Dragula, La Mas Draga, Drag Den, Queen of the Universe, House of Drag and others.',
      'Each season lists its contestant count, episode count, air dates, network, the winner, every runner-up and Miss Congeniality, plus an episode-by-episode placement grid. Seasons with two runners-up show both. Where a queen already has a profile on Queer Guide, her entry links straight to it.',
      'Season, contestant and placement data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/drag-kings', label: 'Drag king competitions' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/competitions/drag-kings': {
    h1: 'Drag king competitions',
    paragraphs: [
      'Competitions for drag kings: King of Drag, the first drag king television series, and the San Francisco Drag King Contest, which has run since 1994 and is decades older than any televised drag competition.',
      'Drag kings are badly served by the record. Only two king competitions have a Wikipedia article at all, which is why this page is short: it reflects what is documented, not what exists.',
      'Contestant and placement data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/drag-series', label: 'Drag competition series' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/competitions/drag-pageants': {
    h1: 'Drag pageantry: Miss Gay America and Miss Continental',
    paragraphs: [
      'Drag pageantry systems, decided at a single event rather than across a television season. Miss Gay America has run since 1973 and Miss Continental since 1980, both older than any drag competition on television, with close to 100 editions between them.',
      'Every titleholder is listed by year. Where a performer already has a profile on Queer Guide, her entry links straight to it.',
      'Titleholder data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/trans-pageants', label: 'Transgender pageants' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/competitions/trans-pageants': {
    h1: 'Transgender beauty pageants',
    paragraphs: [
      'Beauty pageants for transgender women: Miss International Queen, which describes itself as the largest in the world, along with Miss T World, Miss Star International and Miss Fabulous Thailand — over 40 editions in total.',
      'Every titleholder is listed by year with the country she represented. Where a titleholder already has a profile on Queer Guide, her entry links straight to it.',
      'Titleholder data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/drag-pageants', label: 'Drag pageantry' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/competitions/gay-titles': {
    h1: 'Gay titleholder contests',
    paragraphs: [
      'Titleholder contests for gay men, over 40 editions across three contests. Mr Gay World is an international final contested by national delegates; Mr Gay Europe describes itself as a competition about LGBTQIA+ themes rather than a pageant; Mr. Gay India is a national contest.',
      'Every titleholder is listed by year with the country he represented. Where a titleholder already has a profile on Queer Guide, his entry links straight to it.',
      'Titleholder data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/leather-titles', label: 'Leather and fetish titles' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/competitions/leather-titles': {
    h1: 'Leather and fetish title contests',
    paragraphs: [
      'Leather and fetish title contests, both run as multi-day conventions rather than as pageants: International Mr. Leather, held in Chicago since 1979, and Mister International Rubber. Over 70 editions between them.',
      'International Mr. Leather calls itself a convention and competition, and it is not a pageant — the weekend is a leather community gathering of which the title contest is one part. Every titleholder is listed by year.',
      'Titleholder data comes from Wikipedia and is published under CC BY-SA.',
    ],
    links: [
      { href: '/competitions', label: 'All competition types' },
      { href: '/competitions/gay-titles', label: 'Gay titleholder contests' },
      { href: '/personalities', label: 'LGBTQ+ people and performers' },
    ],
  },

  '/venues': {
    h1: 'LGBTQ+ venues — bars, cafés, clubs, and safe spaces',
    paragraphs: [
      'Queer Guide tracks LGBTQ+ venues around the world: gay bars, lesbian bars, queer cafés, drag clubs, dance floors, community centers and bookstores. Every venue is reviewed for relevance to the community before it appears on the map.',
      "Filter by city, country, neighborhood, or by who the space is for — trans-friendly, lesbian-led, queer-owned, sober, BIPOC-led. Each venue page includes location, opening hours, amenities, photos, upcoming events, and links to the venue's own channels so you can verify before you go.",
      'Know a venue we are missing? Submit it and we will review and publish it. Spot something out of date? Edit it.',
    ],
    links: [
      { href: '/events', label: 'Events at queer venues' },
      { href: '/travel', label: 'Country safety guide' },
      // Was '/places', which LocalizedRedirects to /travel. Pointed at the
      // destination matching the LABEL (a city index) rather than at the
      // redirect target — /travel is a trip planner and is already linked on
      // the line above. See the /places note in routeMeta.ts.
      { href: '/cities', label: 'Browse by city or country' },
      { href: '/submit', label: 'Submit a venue' },
    ],
  },

  '/events': {
    h1: 'LGBTQ+ events — Pride, parties, panels, meet-ups',
    paragraphs: [
      'A live calendar of LGBTQ+ events worldwide: Pride marches, drag shows, queer parties, panel discussions, book launches, sports leagues, support groups, and small local meet-ups. Updated continuously from event sources we trust and curated by humans before publication.',
      'Every event page lists the date, time, venue, accessibility notes, ticket link, and tags so you can tell at a glance whether it is for you. Subscribe by RSS or iCal to keep your calendar in sync, or browse by city to plan a trip.',
    ],
    links: [
      { href: '/venues', label: 'Venues hosting events' },
      { href: '/cities', label: 'Events by city' },
      { href: '/travel', label: 'Travel for Pride' },
      { href: '/submit', label: 'Submit an event' },
    ],
  },

  // '/cities' had a STATIC_ROUTE_META entry and NO body entry, and _middleware.ts
  // gates the crawler body on both — so the site's canonical city index served
  // bots a title, a description and nothing else. Every other route in this file
  // links TO /cities; /cities itself was the gap.
  '/cities': {
    h1: 'LGBTQ+ cities — where the map is thickest',
    paragraphs: [
      'A directory of cities worldwide ranked by how much queer life we actually hold for each one: bars, clubs, saunas, cafés, bookshops and community spaces, the queer districts they cluster in, and the Pride events coming up. Berlin, San Francisco, New York, London, Paris, Barcelona, Madrid and Amsterdam lead, but so do Brighton, Sitges, Palm Springs, Puerto Vallarta and West Hollywood — small places with dense queer life that a population ranking buries.',
      'Every city carries its country’s equality score and, where the law criminalises us, says so plainly on the card rather than leaving you to work it out at the airport. Filter by continent or by legal climate, search by name, or open the map to see the whole world coloured by rights.',
    ],
    links: [
      { href: '/travel', label: 'Plan a trip' },
      { href: '/map', label: 'The world map' },
      { href: '/venues', label: 'Venues by city' },
      { href: '/events', label: 'Events by city' },
      { href: '/tags/rights-by-country', label: 'LGBTQ+ rights by country' },
    ],
  },

  '/travel': {
    h1: 'Plan LGBTQ+ trips — destinations, itineraries and bookings',
    paragraphs: [
      'Queer Guide is a trip planner built for queer travelers: pick a destination on the world map of cities, queer villages and pride events, build a day-by-day itinerary with venues, events and stays, and book flights, hotels and activities through trusted partners.',
      "The legal picture is built in, not bolted on. Every country carries its criminalisation status and equality score, every destination shows it before you book, and each trip gets a full safety briefing — because queer travel is not the same as everyone else's travel.",
    ],
    links: [
      { href: '/cities', label: 'Browse cities' },
      { href: '/hotels', label: 'LGBTQ+ friendly hotels' },
      { href: '/venues', label: 'Venues at your destination' },
      { href: '/help', label: 'Crisis support abroad' },
    ],
  },

  '/history': {
    h1: 'Queer history timeline — milestones of LGBTQ+ life worldwide',
    paragraphs: [
      'Thousands of dated, sourced milestones of LGBTQ+ history, organized into narrative eras: hidden lives before 1800, criminalization under empire, the birth of a movement (1868–1932), destruction under fascism, the homophile years, liberation after Stonewall (1969–1981), the AIDS crisis, legal recognition, the marriage-equality wave of the 2010s, and the backlash of the present day.',
      'Every milestone names its date, place, and sources — uprisings and firsts alongside criminalization and setbacks. Filter by country, theme, or impact, or walk the full chronology era by era.',
    ],
    links: [
      { href: '/personalities', label: 'Notable LGBTQ+ figures' },
      { href: '/travel', label: 'LGBTQ+ rights by country today' },
      { href: '/news', label: 'Current LGBTQ+ news' },
    ],
  },

  '/culture/visual': {
    h1: 'Queer visual culture — flags, historic marks and community signals',
    paragraphs: [
      'Explore literal pride flags, adapted transit-line artwork, reclaimed historic symbols and Queer Guide wayfinding as a connected visual culture rather than decoration.',
      'Every published association is selected or editor-reviewed and carries a visible reason. Adult scene signals are hidden in Safe Mode and require a separate age affirmation; personal identity is never inferred from an association.',
    ],
    links: [
      { href: '/history', label: 'Queer history timeline' },
      { href: '/guides', label: 'Editorial guides' },
      { href: '/tags', label: 'LGBTQ+ glossary' },
    ],
  },

  '/news': {
    h1: 'LGBTQ+ news — daily, curated, ad-free',
    paragraphs: [
      "A daily feed of LGBTQ+ news drawn from trusted outlets, deduplicated, tagged by topic, and free of trackers and ads. We don't write the stories — we surface the ones that matter and credit the original sources.",
      'Filter by region, language, or topic — trans rights, same-sex marriage, healthcare access, hate-crime tracking, sport, culture, history. Sources we link to are vetted; sources we exclude are listed publicly so you can see our editorial criteria.',
    ],
    links: [
      { href: '/blog', label: 'Long-form essays' },
      { href: '/tags', label: 'Knowledge & guides' },
      { href: '/about', label: 'Editorial standards' },
    ],
  },

  '/culture': {
    h1: 'Queer symbols',
    paragraphs: [
      'Signs the community has used to find, mark and defend itself: the pink and black triangles, lambda, labrys, green carnation, violets, lavender, freedom rings and more, with what each one means and when it came into use.',
    ],
    links: [
      { href: '/tags/c/symbols-flags', label: 'Pride flags' },
      { href: '/history', label: 'Queer history timeline' },
      { href: '/tags', label: 'Glossary' },
    ],
  },

  '/days': {
    h1: 'LGBTQ+ awareness days and observances',
    paragraphs: [
      'The annual days the community marks: World AIDS Day, Transgender Day of Remembrance, IDAHOBIT, Coming Out Day, Bi and Lesbian Visibility Days, Intersex Awareness Day and more. Each page gives the date for your country, what the day marks, and the events and news linked to it.',
    ],
    links: [
      { href: '/events', label: 'LGBTQ+ events' },
      { href: '/history', label: 'Queer history timeline' },
      { href: '/help', label: 'Crisis support' },
    ],
  },

  '/guides': {
    h1: 'LGBTQ+ guides, lists and quests',
    paragraphs: [
      'Editorial guides, curated lists and community quests for queer travel, nightlife, culture and local scenes. Each one collects venues, events, places and products we have checked, with a short note on why each pick is there.',
    ],
    links: [
      { href: '/venues', label: 'LGBTQ+ venues' },
      { href: '/events', label: 'LGBTQ+ events' },
      { href: '/travel', label: 'Travel by destination' },
    ],
  },

  '/podcasts': {
    h1: 'LGBTQ+ podcasts',
    paragraphs: [
      'Queer podcasts from around the world, indexed show by show and episode by episode. History, politics, health, culture, sex and community, in the words of the people making them.',
      'Episodes stream from each show\u2019s own feed \u2014 nothing is re-hosted, and every show links back to its publisher and its RSS feed so you can subscribe wherever you already listen.',
    ],
    links: [
      { href: '/news', label: 'LGBTQ+ news' },
      { href: '/tags', label: 'Knowledge & guides' },
    ],
  },

  // The previous copy claimed "Every listing is checked for queer ownership …
  // no rainbow-washing" against a catalogue where 24 of 2,583 brands (0.93%)
  // carry ownership_tags. What the ingestion pipeline actually verifies is
  // RELEVANCE (the marketplace-relevance LLM gate), not ownership — so that is
  // what this says. Ownership is a per-brand label we can defend, not a claim
  // over the whole shelf.
  '/marketplace': {
    h1: 'LGBTQ+ marketplace',
    paragraphs: [
      'Books, apparel, art, home goods, beauty and music for and about the LGBTQ+ community. Every listing is screened for relevance to queer life before it appears.',
      // Second half absorbed from the deleted '/shop' body when the two pages
      // merged: "collected on their own shelf, with the count stated plainly"
      // and the explicit statement that most brands carry nothing either way
      // are the honest-coverage sentences that make the labelled set defensible.
      'Brands we have verified as queer-owned carry an explicit label and are collected on their own shelf, with the count stated plainly; most brands carry no ownership information either way, so we do not claim it for them. Where a brand has a direct shop, we link to it. Where we earn affiliate revenue, we say so on the page; that revenue keeps Queer Guide free.',
    ],
    links: [
      // /marketplace/categories was reachable to crawlers only through the old
      // '/shop' body. Dropping that body without this line would have removed
      // the sole internal link to the category index.
      { href: '/marketplace/categories', label: 'Shop by category' },
      { href: '/about', label: 'How we vet listings' },
      { href: '/donate', label: 'Other ways to support us' },
    ],
  },

  '/hotels': {
    h1: 'LGBTQ+ friendly hotels and accommodations',
    paragraphs: [
      "Stays where queer guests are genuinely welcome — not just tolerated. Each property listed has been vetted against community feedback and the operator's track record on LGBTQ+ inclusion.",
      'Browse by city, country, or proximity to nightlife and Pride events. Each page includes booking links, rates, neighborhood notes, and accessibility information.',
    ],
    links: [
      { href: '/travel', label: 'Country safety ratings' },
      { href: '/cities', label: 'Browse by city' },
      { href: '/venues', label: 'What is nearby' },
    ],
  },

  // Intent Router pages. Their `links` point DOWNWARD into the canonical browse
  // and detail routes: these are hubs that pass authority to the pages carrying
  // the rankings, never competitors for the same queries.
  '/going-out': {
    h1: 'Going out — LGBTQ+ bars, clubs and nightlife',
    paragraphs: [
      'Where to go out, wherever you are: queer bars, clubs, cafés, saunas and the spaces in between, listed by the community rather than by whoever paid to be there.',
      'We lead with places rather than a calendar, because event listings depend on organisers telling us and our coverage is uneven. Where something is on, we show it and say which time window it came from — an empty week means we have no record, not that nothing is happening.',
    ],
    links: [
      { href: '/venues', label: 'Browse every venue' },
      { href: '/events', label: 'All upcoming events' },
      { href: '/map', label: 'See it on the map' },
      { href: '/cities', label: 'Nightlife by city' },
    ],
  },

  '/tags/rights-by-country': {
    h1: 'LGBTQ+ rights and safety, country by country',
    paragraphs: [
      'The legal position for LGBTQ+ people in all 250 countries and territories: whether same-sex acts are criminalised, whether the penalty can be death, whether partnerships are recognised, and a composite equality score.',
      'This is the most completely covered data on Queer Guide — every country has a recorded criminalisation status. Where a country has no equality score we say "not scored" rather than inventing a default.',
      'We can tell you what the law says. We cannot tell you what it means for your particular situation, and this is not legal advice. If you need help now, the crisis lines are one click away.',
    ],
    links: [
      { href: '/travel', label: 'Plan safer queer travel' },
      // Was '/support', which LocalizedRedirects to /help — and /help is
      // already the next link in this very list, so following the redirect
      // target would have made one of the two a duplicate. '/organizations' is
      // what the label names, and is where /support's own body pointed.
      { href: '/organizations', label: 'Find support organizations' },
      { href: '/help', label: 'Crisis hotlines' },
      { href: '/news', label: 'Rights news' },
    ],
  },

  // Paired with the '/tags/rights-by-country/sources' entry in STATIC_ROUTE_META. Both are
  // required: _middleware.ts gates the crawler body on `indexable` AND on a
  // body entry existing, so META alone yields an indexable page with no
  // content for a bot to read.
  '/tags/rights-by-country/sources': {
    h1: 'Where this data comes from',
    paragraphs: [
      'Every legal status on Queer Guide — criminalisation, partnership recognition, anti-discrimination protection, gender recognition, conversion therapy and intersex bodily integrity — comes from the ILGA World Database, re-imported nightly.',
      'The equality score is a 0–100 composite we compute from that record. It opens at 50 and adds points per recorded right, which means a country we hold almost nothing about lands mid-scale rather than reading as unknown. A middling score can mean middling rights or thin data, and the number cannot tell you which.',
      'It is national, so where rights vary by state or province a single figure averages that away. It records statutes, not enforcement. And several facts that matter most to trans travellers — facility access, how identity documents are treated at borders, access to gender-affirming healthcare — are not in this dataset at all. It is not a safety rating.',
    ],
    links: [
      { href: '/tags/rights-by-country', label: 'Rights by country' },
      {
        href: '/tags/rights-by-country/methodology',
        label: 'How the equality score is calculated',
      },
      { href: '/travel', label: 'Plan safer queer travel' },
      { href: '/help', label: 'Crisis hotlines' },
    ],
  },

  // Paired with '/tags/rights-by-country/methodology' in STATIC_ROUTE_META.
  '/tags/rights-by-country/methodology': {
    h1: 'How the equality score is calculated',
    paragraphs: [
      `The equality score is a 0–100 number computed nightly from the ILGA World Database. Each country starts at ${EQUALITY_SCORE_START}; points are added or subtracted for each recorded fact, then the total is held between 0 and 100. The highest possible total is ${EQUALITY_SCORE_RAW_MAX}, so 100 means "at least 100".`,
      ...methodParagraphs,
      `Tiers: ${tierSummary}. Cite the score as Queer Guide and the legal facts as the ILGA World Database, with the date accessed.`,
    ],
    links: [
      { href: '/tags/rights-by-country', label: 'Rights by country' },
      { href: '/tags/rights-by-country/sources', label: 'Where this data comes from' },
      { href: '/tags/rights-by-country/trans', label: 'Trans rights and safety' },
    ],
  },

  // Paired with '/press' in STATIC_ROUTE_META. The page body is CMS content
  // the crawler does not see, so this carries the link-to-us part.
  '/press': {
    h1: 'Press and media',
    paragraphs: [
      'Resources for journalists, researchers and anyone who wants to link to Queer Guide. You are welcome to link to any page; the ones most often cited are LGBTQ+ rights by country, how the equality score is calculated, crisis lines by country, and the drug combination chart.',
      'A data badge is available at https://queer.guide/images/badge/queer-guide-data-v1.svg for pages that use our rights data. When you use that data, credit Queer Guide and the ILGA World Database, which maintains the underlying legal record.',
    ],
    links: [
      { href: '/tags/rights-by-country', label: 'LGBTQ+ rights by country' },
      {
        href: '/tags/rights-by-country/methodology',
        label: 'How the equality score is calculated',
      },
      { href: '/help', label: 'Crisis lines by country' },
      { href: '/tags/interactions', label: 'Drug combination chart' },
    ],
  },

  // Paired with '/tags/rights-by-country/trans' in STATIC_ROUTE_META, per the note above.
  '/tags/rights-by-country/trans': {
    h1: 'Trans rights and safety',
    paragraphs: [
      'Whether a country will change your gender marker, and what it makes you give up first. A country can permit a document change and still require surgery, a psychiatric diagnosis or a divorce, so those are counted separately here rather than collapsed into a single "recognition" yes or no.',
      'Alongside the law we show TGEU’s Trans Murder Monitoring: aggregate counts of documented killings of trans and gender-diverse people since 2008. These counts are never folded into a safety score. They depend on local reporting and trans-led organisations that do not exist everywhere, so a low number means little was recorded, not that a place is safe.',
      'Our legal source does not record facility access, how identity documents are treated at borders, or access to gender-affirming healthcare. Those are often what decides how a journey actually goes, and we say so rather than letting a clean-looking verdict imply otherwise.',
    ],
    links: [
      { href: '/tags/rights-by-country', label: 'All LGBTQ+ rights by country' },
      { href: '/tags/rights-by-country/sources', label: 'Where this data comes from' },
      { href: '/travel', label: 'Plan safer queer travel' },
      { href: '/help', label: 'Crisis hotlines' },
    ],
  },

  // Tracks the page, which leads with places rather than a member grid. The
  // previous body promised friends/dates/travel-buddies first; the page now
  // opens on community spaces, groups and events, and a crawler body that
  // describes a different page than the one a visitor lands on is the exact
  // divergence this module exists to prevent.
  '/meet': {
    h1: 'Meet people',
    paragraphs: [
      'Where queer people actually gather: community centres and queer neighbourhoods, the groups you can join, what is on nearby, and the bars and cafes people are regulars at.',
      'Member profiles sit alongside all of that rather than in front of it. Everyone listed chose to be, profiles are shown to signed-in members only, and dating is a separate opt-in deck behind its own age gate.',
    ],
    links: [
      { href: '/meet/groups', label: 'Groups to join' },
      { href: '/meet/members', label: 'Browse members' },
      { href: '/going-out', label: 'Where people are going tonight' },
    ],
  },

  // No '/support' entry: the route is a LocalizedRedirect to /help, so React
  // never renders a page there and _middleware.ts gates the bot body on
  // `indexable` — which /support no longer is. It carried a full body and its
  // own STATIC_ROUTE_META for as long as both existed, so crawlers indexed
  // real copy at a URL that bounces every human to /help. Same shape as the
  // '/shop' note in routeMeta.ts. The organization count and the "an empty
  // result means we have no record" caveat belong on /organizations, which has
  // meta but still no body here.

  // No '/shop' body: it 301s to /marketplace, so no crawler can reach it — the
  // same dead-copy bug as '/resources' below. Its verified-brands sentences were
  // folded into '/marketplace' above rather than deleted, and its unique
  // /marketplace/categories link moved there too.

  // Keyed '/resources' until 2026-08 — same dead-copy bug as '/help-hotlines'
  // below: public/_redirects 301s /resources to /tags, so no crawler could
  // reach this body and the canonical tag glossary served the generic fallback.
  // Found by routeMeta.contract.test.ts, not by hand.
  // The copy here described a "resources library" — coming-out guides,
  // healthcare references, legal explainers, reading lists — because it was
  // written for '/resources' and only ever RE-KEYED to '/tags' (see the note
  // above), never rewritten. So the one URL stated three different subjects at
  // once: <title> "LGBTQ+ Glossary & Tag Index", <h1> "Queer Knowledge Hub —
  // guides, references, and reading lists", and a description about browsing
  // terms. It is the glossary; the title and description were the correct two.
  //
  // The category links are the real /tags/c/:slug hubs the SPA itself renders,
  // not decoration: they are the only crawlable path from here into the 2,604
  // tag pages, which nothing else on the page links to.
  '/tags': {
    h1: 'Knowledge',
    paragraphs: [
      'Queer identities, relationships, health, culture, people, history and rights. Choose a section or search for a topic.',
    ],
    links: KNOWLEDGE_SECTIONS.map((section) => ({ href: section.to, label: section.label })),
  },
  ...Object.fromEntries(
    KNOWLEDGE_SECTIONS.filter((section) => section.to.startsWith('/knowledge/')).map((section) => [
      section.to,
      {
        h1: section.label,
        paragraphs: [section.description],
        links: [
          { href: '/tags', label: 'Knowledge' },
          ...section.categories.map((slug) => ({
            href: `/tags/c/${slug}`,
            label: slug.replaceAll('-', ' '),
          })),
          ...(section.id === 'rights'
            ? [{ href: '/tags/rights-by-country', label: 'Rights by country' }]
            : []),
          ...(section.id === 'safety'
            ? [
                { href: '/help', label: 'Help & crisis support' },
                { href: '/organizations?role=support', label: 'Support organizations' },
              ]
            : []),
        ],
      },
    ]),
  ),

  '/personalities': {
    h1: 'Queer personalities — people who shaped us',
    paragraphs: [
      'Notable LGBTQ+ figures past and present: activists, artists, writers, scientists, athletes, and politicians. Each profile is short, sourced, and links onward to deeper material.',
      'Use the directory to discover queer history beyond the canonical names, or to look up someone you just heard about and want to learn more.',
    ],
    links: [
      { href: '/tags', label: 'Knowledge hub' },
      { href: '/blog', label: 'Long-form essays' },
    ],
  },

  // No '/places' entry: the route is a LocalizedRedirect to /travel, so this
  // body was copy describing a page no reader ever reaches. Same reasoning as
  // the '/support' note above. The queer-villages material it carried has no
  // home on /travel (a trip planner) or /cities (a city index) — recorded here
  // rather than silently dropped, since re-siting it is a content decision.

  '/claim-or-register': {
    h1: 'Claim ownership or register something new',
    paragraphs: [
      'To claim an existing listing, open its page and choose Claim or manage listing. Sign in and use an available email domain, email link or website code option, or submit an official evidence URL and your role for admin review. Track claims and edit verified listings in My listings.',
      'To register something new, search for duplicates first, sign in or create an account, then choose a submission type. Add accurate details and official contact information, review your submission and send it for moderation. Submission does not automatically grant ownership or mean immediate publication.',
    ],
    links: [
      { href: '/search', label: 'Find your listing' },
      { href: '/hub/listings', label: 'My listings' },
      { href: '/contact?category=support', label: 'Get help with a claim' },
      { href: '/submit', label: 'Add something new' },
    ],
  },
  '/about': {
    h1: 'About Queer Guide',
    paragraphs: [
      'Queer Guide exists because the LGBTQ+ community deserves a resource that is queer-owned, ad-free, tracker-free, and built to last. We are independent — not venture-backed, not advertising-driven, not for sale.',
      'Use Queer Guide to explore LGBTQ+ venues, events, destinations, news and community knowledge. Public information is available without an account; member features have their own sign-in and privacy controls. Contributions and corrections help keep the guide useful. Contact the team to report a problem with a listing, ask about the project, or discuss a contribution.',
      'The platform is run by a small team and a wider network of contributors. Editorial decisions are made by queer people. We publish our funding sources, our moderation policies, and our limits in plain language.',
      'How we protect you: in countries that criminalise queer people, venues, events and hotels are shown only to signed-in members, and cruising spots are members-only in every country. Member profiles are shown only to signed-in members, never to visitors or search engines, and appearing nearby is off by default; when on, a location is blurred to about 750 m (2 km in high-risk areas) and clears within an hour. Messages, photos and shared cards are end-to-end encrypted, with security codes to check who you are talking to, and a reported message carries proof it was really sent. Sign-in supports passkeys and two-factor codes, with a list of signed-in sessions and an email for each new device. Discreet notifications remove names and message text, and a quick-exit button leaves the site in one tap. Email, phone, birth year, accessibility needs and last-online time are never shown on a profile. Idle sign-ins end after 90 days, security logs are deleted after 180 days and check-in locations after 30. Members can export or delete their account themselves.',
    ],
    links: [
      { href: '/vision', label: 'Our vision' },
      { href: '/values', label: 'Our values' },
      { href: '/press', label: 'Press' },
      { href: '/donate', label: 'Support the project' },
      { href: '/privacy', label: 'Privacy policy' },
      { href: '/help', label: 'Crisis and support lines' },
    ],
  },

  '/contact': {
    h1: 'Contact Queer Guide',
    paragraphs: [
      'Contact the Queer Guide team about the platform, a listing, a correction, a partnership or a technical problem. The contact page provides a form with a category so the message reaches the right team inbox. Give the page address and enough detail to reproduce a problem, including what you expected to happen. You can browse the public guide without sending a message or creating an account.',
      'The contact form asks for your name, email address and message. Replies go to the email address you provide. This is ordinary email at our end: avoid including sensitive identity information or private travel details that are not needed to investigate the issue. For a security vulnerability, use the published security reporting address, security@queer.guide. Read the privacy policy before sharing personal information.',
    ],
    links: [
      { href: '/privacy', label: 'Privacy policy' },
      { href: '/about', label: 'About Queer Guide' },
      { href: 'mailto:security@queer.guide', label: 'Report a security vulnerability' },
    ],
  },
  '/privacy': {
    h1: 'Queer Guide privacy policy',
    paragraphs: [
      'This is a summary of the privacy information for Queer Guide. Most public guide content can be browsed without an account. Account and community features process the information you choose to provide, and optional identity and intimate-profile fields can include sensitive personal data. Review the full published policy in the interactive page before using these features, and share only what you are comfortable disclosing.',
      'The published policy explains account information, optional sensitive information, service providers and international processing. It also covers first-party usage analytics: with consent, these include page views, interactions and searches. Account-linked interaction records and temporary session records are described separately. Cookie preferences let you change analytics consent. For questions about your information or a privacy request, use the contact page. Linked booking and shopping sites have their own privacy policies.',
    ],
    links: [
      { href: '/contact', label: 'Privacy questions and requests' },
      { href: '/cookies', label: 'Cookie policy' },
    ],
  },

  '/blog': {
    h1: "What's new on Queer Guide",
    paragraphs: ['Product updates, new features and improvements to Queer Guide, newest first.'],
    links: [
      { href: '/feedback', label: 'Share feedback' },
      { href: '/about', label: 'About Queer Guide' },
    ],
  },

  '/donate': {
    h1: 'Support Queer Guide',
    paragraphs: [
      'Queer Guide is independent and ad-free. Donations and partnerships with aligned organizations are what keep it running. If the platform is useful to you, consider supporting it.',
      'One-time and recurring donations both help. We publish our funding sources transparently.',
    ],
  },

  // Keyed '/help-hotlines' until 2026-08, which no crawler could ever reach:
  // public/_redirects 301s that path to /help at the edge, and there was no
  // '/help' key — so the canonical crisis page served the generic fallback body
  // while this hand-written copy sat dead. buildNoscriptHtml still returns null
  // for /help (crisis routes keep the default hotline <noscript>); this entry
  // feeds buildBodyHtml, the crawler's first-pass body.
  // The next three pages render their data client-side; these intros plus the
  // live link lists in hubLinks.ts are what a crawler or link-checker sees.
  '/tags/sex-relationships': {
    h1: 'Sex & relationships',
    paragraphs: [
      'Sexual well-being, positions, advice, relationships, toys, kink and BDSM. Start with a topic or search the glossary.',
      'Read about desire and body image, explore positions and toys, or start with communication and relationship agreements. Existing glossary entries provide definitions, references and related reading.',
      'Consent, negotiation and aftercare connect the topics. Continue to Health for STI testing, prevention, chemsex and finding care.',
    ],
    links: [
      { href: '/tags/c/sexual-health', label: 'Sexual well-being' },
      { href: '/tags/c/sex-positions', label: 'Sex positions' },
      { href: '/tags/c/practices-play', label: 'Sex advice' },
      { href: '/tags/c/relationship-structures', label: 'Sex & relationships' },
      { href: '/tags/c/gear-aesthetics', label: 'Sex toys' },
      { href: '/tags/c/bdsm-power-exchange', label: 'Kink & BDSM' },
      { href: '/tags/c/safer-sex', label: 'Consent & safer sex' },
      { href: '/tags/libido', label: 'Libido' },
      { href: '/tags/sexual-response-cycle', label: 'Sexual response cycle' },
      { href: '/tags/body-image', label: 'Body image' },
      { href: '/tags/missionary', label: 'Missionary' },
      { href: '/tags/doggy-style', label: 'Doggy style' },
      { href: '/tags/side', label: 'Side' },
      { href: '/tags/communication', label: 'Communication' },
      { href: '/tags/sexual-boundaries', label: 'Sexual boundaries' },
      { href: '/tags/masturbation', label: 'Masturbation' },
      { href: '/tags/monogamy', label: 'Monogamy' },
      { href: '/tags/polyamory', label: 'Polyamory' },
      { href: '/tags/open-relationship', label: 'Open relationship' },
      { href: '/tags/sex-toy', label: 'Sex toys: an introduction' },
      { href: '/tags/vibrator', label: 'Vibrators' },
      { href: '/tags/dildo', label: 'Dildos' },
      { href: '/tags/strap-on', label: 'Strap-ons' },
      { href: '/tags/kink', label: 'Kink' },
      { href: '/tags/bdsm', label: 'BDSM' },
      { href: '/tags/bondage', label: 'Bondage' },
      { href: '/tags/aftercare', label: 'Aftercare' },
      { href: '/tags/consent', label: 'Consent' },
      { href: '/tags/negotiation', label: 'Negotiation' },
      { href: '/tags/sti-guide', label: 'STI guide' },
      { href: '/tags/health', label: 'Health guides & support' },
      { href: '/tags', label: 'Search the glossary' },
    ],
  },
  '/tags/health': {
    h1: 'LGBTQ+ health guides and resources',
    paragraphs: [
      'Sexual health, chemsex, mental well-being and gender-affirming care. Find a guide, understand a chart or look for support.',
      'Start with the STI guide for transmission, prevention and testing windows. The testing finder connects you to HIV, STI and hepatitis testing services.',
      'Explore the Chemsex Wheel, the interactive pharmacosex model, the drug interaction chart and the consent diagram. Browse health topics or find a support organization through the links below.',
    ],
    links: [
      { href: '/tags/sti-guide', label: 'STI guide' },
      { href: '/tags/sti-guide#testing-sites', label: 'Find a testing site' },
      { href: '/tags/chemsex#chemsex-wheel', label: 'Chemsex Wheel' },
      { href: '/tags/chemsex#pharmacosex', label: 'Why people mix: the pharmacosex model' },
      { href: '/tags/interactions', label: 'Drug interaction chart' },
      { href: '/tags/chemsex#figure', label: 'Consent diagram' },
      { href: '/tags/chemsex#myths', label: 'Chemsex myths & facts' },
      { href: '/tags/c/sexual-health', label: 'Sexual health' },
      { href: '/tags/c/mental-health', label: 'Mental health' },
      { href: '/tags/c/trans-health', label: 'Trans health & gender-affirming care' },
      { href: '/tags/c/physical-reproductive', label: 'Body & reproductive health' },
      { href: '/tags/c/substances-harm-reduction', label: 'Substances & recovery' },
      { href: '/organizations?role=support', label: 'Support organizations' },
      { href: '/help', label: 'Help & crisis support' },
    ],
  },
  '/tags/interactions': {
    h1: 'Drug combination chart',
    paragraphs: [
      'Which substances are dangerous to combine. Each pair carries a risk rating, credited to the harm-reduction or regulatory source that assessed it.',
      'Use the interactive chart to select substances and inspect the information attached to a combination. Follow the cited source for the basis of an assessment and its limitations. This introduction does not reproduce the live chart or assign a risk rating to any particular pair. A missing combination or an absent warning must not be read as confirmation that a combination is safe.',
      'This is harm-reduction information, not medical advice. If someone is unwell after mixing substances, call your local emergency number.',
    ],
    links: [
      { href: '/tags/health', label: 'Health guides and resources' },
      { href: '/tags/sti-guide', label: 'STI guide' },
      { href: '/help', label: 'Crisis lines by country' },
      { href: '/tags', label: 'Glossary' },
    ],
  },
  '/tags/sti-guide': {
    h1: 'STI guide: transmission, testing and protection',
    paragraphs: [
      'How sexually transmitted infections spread, when a test can detect them, and which prevention method protects against which infection.',
      'Testing is free or low-cost in many places. Ask a sexual-health clinic about the right test window for your situation.',
    ],
    links: [
      { href: '/tags/health', label: 'Health guides and resources' },
      { href: '/tags/interactions', label: 'Drug combination chart' },
      { href: '/organizations', label: 'Support organizations' },
      { href: '/tags', label: 'Glossary' },
    ],
  },
  '/organizations': {
    h1: 'LGBTQ+ organizations and support groups',
    paragraphs: [
      'Find LGBTQ+ organizations, community services, advocacy groups, publishers and sellers in the Queer Guide directory. Browse by role and country to locate relevant groups, then open an organization page for its description and published contact links. The directory brings different kinds of community organizations together so you can compare their focus before deciding whom to contact.',
      'An organization listing is a starting point for finding support or learning about local community work. Check the organization’s own website for current services, eligibility, opening times and ways to get in touch. For urgent help, use the separate crisis-line directory. If a listing is missing or out of date, send Queer Guide a correction with the relevant page URL and a public source.',
    ],
    links: [
      { href: '/help', label: 'Crisis lines by country' },
      { href: '/travel', label: 'Explore destinations' },
      { href: '/contact', label: 'Suggest a correction' },
    ],
  },

  '/help': {
    h1: 'LGBTQ+ help hotlines and crisis support',
    paragraphs: [
      'Free, confidential hotlines and crisis lines for LGBTQ+ people, organized by country. If you are in immediate danger, call your local emergency number first — these lines are for support, not emergency dispatch.',
      'Lines we list have been verified for current operation and queer-affirming intake. If you find a number that is no longer working or that does not feel safe, please tell us.',
    ],
    links: [
      { href: '/tags', label: 'Other support resources' },
      // /help is the intent that replaced /support, and this is where the
      // deleted /support body pointed for the organizations directory. Added
      // when both intent lists were derived from INTENT_NAV, which revealed
      // /help had only 2 outbound links against the hub minimum of 3 — unseen
      // while those lists hand-named '/support' instead.
      { href: '/organizations', label: 'Support organizations by country' },
      { href: '/feedback', label: 'Report an outdated number' },
    ],
  },
};

const FALLBACK_PARAGRAPH_FOR = (description: string) =>
  `${description} This page is part of Queer Guide, the independent, community-led, ad-free guide to LGBTQ+ life worldwide.`;

/**
 * Per-route <noscript> fallback (P3.3). Returns content that replaces the
 * global default (crisis-hotline block) in index.html. Crisis routes keep
 * the default so the fallback stays useful for users who arrive without
 * JS — `null` signals "leave alone".
 */
export function buildNoscriptHtml(pathname: string): string | null {
  const clean = trimTrailingSlashes(pathname) || '/';
  if (clean === '/help-hotlines' || clean.startsWith('/help')) return null;
  if (clean.startsWith('/safety') || clean.startsWith('/report-')) return null;

  const entry = STATIC_ROUTE_BODY[clean];
  if (!entry) return null;

  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const intro = entry.paragraphs[0] ?? '';
  const links = (entry.links ?? COMMON_FOOTER_LINKS).slice(0, 5);
  const linksHtml = links
    .map((l) => `<li><a href="${escape(l.href)}">${escape(l.label)}</a></li>`)
    .join('');

  return `<div style="max-width:640px;margin:2rem auto;padding:1rem;font-family:system-ui,sans-serif;border:1px solid currentColor;border-radius:8px">
  <p style="margin:0 0 .5rem;font-size:1.25rem">${escape(entry.h1)}</p>
  <p style="margin:0 0 .75rem">${escape(intro)}</p>
  <ul style="margin:0;padding-left:1.25rem;line-height:1.7">${linksHtml}</ul>
  <p style="margin-top:1rem">Enable JavaScript to see the full interactive page. For crisis support, see <a href="/help">help hotlines</a>.</p>
</div>`;
}

export function buildBodyHtml(
  pathname: string,
  fallback: { title: string; description: string },
): string {
  const clean = trimTrailingSlashes(pathname) || '/';
  const entry = STATIC_ROUTE_BODY[clean];

  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let h1: string;
  let paragraphs: string[];
  let links: { href: string; label: string }[];

  if (entry) {
    h1 = entry.h1;
    paragraphs = entry.paragraphs;
    links = entry.links ?? COMMON_FOOTER_LINKS;
  } else {
    h1 =
      fallback.title
        .replace(/\s*\|\s*Queer Guide.*$/, '')
        .replace(/\s*—.*$/, '')
        .trim() || fallback.title;
    paragraphs = [FALLBACK_PARAGRAPH_FOR(fallback.description)];
    links = COMMON_FOOTER_LINKS;
  }

  const paragraphsHtml = paragraphs.map((p) => `<p>${escape(p)}</p>`).join('\n      ');
  const linksHtml = links
    .map((l) => `<li><a href="${escape(l.href)}">${escape(l.label)}</a></li>`)
    .join('\n        ');

  const previewFonts = clean === '/venues' ? ' data-preview-fonts="optional"' : '';
  return `<main data-prerendered="bot-ua"${previewFonts}>
    <article>
      <h1>${escape(h1)}</h1>
      ${paragraphsHtml}
    </article>
    <nav aria-label="Site sections">
      <h2>Explore Queer Guide</h2>
      <ul>
        ${linksHtml}
      </ul>
    </nav>
  </main>`;
}
