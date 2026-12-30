import { KNOWLEDGE_SECTIONS } from '../../src/config/knowledgeSections';
import { HUB_META, MARKETPLACE_DEPARTMENT_META } from '../../src/lib/seoMeta';

/**
 * Per-route SEO metadata. Source of truth consumed by the Pages middleware.
 * Titles ≤ 60 chars, descriptions ≤ 155 chars (Google snippet limits).
 */

import { TITLE_SUFFIX } from '../../src/lib/siteTitle';
import { trimTrailingSlashes } from '../../src/lib/trimTrailingSlashes';

export type RouteMeta = {
  title: string;
  description: string;
  ogImage?: string;
};

export const SITE_ORIGIN = 'https://queer.guide';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/og-image.png`;

const DEFAULT_DESCRIPTION =
  'The global guide to LGBTQ+ venues, events, travel and community. Find safe spaces near you and around the world.';

export const DEFAULT_META: RouteMeta = {
  title: 'Queer Guide — LGBTQ+ Travel Guide, Venues & Events',
  description: DEFAULT_DESCRIPTION,
  ogImage: DEFAULT_OG_IMAGE,
};

export const STATIC_ROUTE_META: Record<string, RouteMeta> = {
  ...Object.fromEntries(
    KNOWLEDGE_SECTIONS.filter((section) => section.to.startsWith('/knowledge/')).map((section) => [
      section.to,
      { title: `${section.label} | Queer Guide`, description: section.description },
    ]),
  ),
  ...MARKETPLACE_DEPARTMENT_META,
  '/pricing': {
    title: 'Queer Guide pricing and free public access',
    description:
      'Free public guide, REST API and MCP access, optional donations and external vendor pricing.',
  },
  '/mcp': {
    title: 'Queer Guide MCP server — Model Context Protocol',
    description:
      'Connect agents to the official Queer Guide MCP server for public LGBTQ+ search, entity details and travel knowledge.',
  },
  '/cli': {
    title: 'Queer Guide CLI — official command-line tool',
    description:
      'Download the official Queer Guide CLI for public guide pages and live LGBTQ+ search. Node.js 22+, no dependencies or API key.',
  },
  '/docs': {
    title: 'Queer Guide public API and agent documentation',
    description:
      'Read Queer Guide content without an API key. REST endpoints, OpenAPI, Markdown negotiation, MCP and agent usage examples.',
  },
  '/technical': {
    title: 'Technical pages: API, open data and methods | Queer Guide',
    description: 'The Queer Guide API, open data, methods, standards and tools in one place.',
  },
  '/': {
    title: 'Queer Guide — LGBTQ+ Travel Guide, Venues & Events',
    description: DEFAULT_DESCRIPTION,
  },
  '/venues': HUB_META['/venues'],
  '/events': HUB_META['/events'],
  // "Queer-Owned Marketplace" until 2026-08: only 24 of 2,583 brands carry
  // ownership_tags (0.93%), so a page-level ownership claim was indexed against
  // a catalogue that is 99% unverified. Ownership is a labelled property of the
  // brands we have actually checked, never an adjective for the whole shelf.
  '/marketplace': HUB_META['/marketplace'],
  '/hotels': HUB_META['/hotels'],
  // No '/places' entry: the route is a LocalizedRedirect to /travel. Exactly
  // the '/shop' case documented below, except the redirect is CLIENT-SIDE, so
  // the edge answers 200 and nothing flagged it — routeMetaContract's
  // redirectedSources parses public/_redirects only, and the Intent Router
  // check reads INTENT_NAV, which has named /travel (not /places) for a while.
  // So this entry sat in sitemap-static.xml advertising a redirect, with a full
  // STATIC_ROUTE_BODY behind it. Both are gone; /places is noindexed below.
  // Without an exact entry, dynamicMeta() reads this as `/city/:slug` and
  // titles the page "Compare — City".
  '/city/compare': {
    title: 'Compare Cities Side by Side | Queer Guide',
    description:
      'Compare two cities on LGBTQ+ equality score, currency, language, timezone and airport before you travel.',
  },
  '/travel': {
    title: 'Plan LGBTQ+ Trips — Queer Travel Planner | Queer Guide',
    description:
      'Build a queer trip in one place: pick a destination on the map, plan the days, and book flights, stays and activities — with the legal picture built in.',
  },
  '/map': {
    title: 'LGBTQ+ World Map — Venues, Events, Safety | Queer Guide',
    description:
      'An interactive world map of queer venues, events, communities, and country-level safety information.',
  },
  '/meet/members': {
    title: 'Community Directory | Queer Guide',
    description:
      'Browse community members, organizations and creators in the global queer directory.',
  },
  '/history': {
    title: 'Queer History Timeline — Milestones | Queer Guide',
    description:
      'Milestones of LGBTQ+ history: uprisings, decriminalizations, marriage equality and setbacks — dated, sourced, worldwide.',
  },
  '/personalities': HUB_META['/personalities'],
  // The tag glossary lives at /tags; /resources is a legacy redirect to it, so
  // the canonical page — and the route the SEO check samples — is /tags. Copy
  // mirrors the client-side `useMeta` call in src/pages/TagsIndex.tsx.
  // Category pages (/tags/c/:slug) are handled by dynamicMeta below.
  '/tags': {
    title: 'LGBTQ+ Knowledge & Guides | Queer Guide',
    description:
      'Explore LGBTQ+ identities, relationships, health, culture, personalities, history, awareness days, rights and safety.',
  },
  // Needs an exact entry for the same reason /tags/c/:slug needed a branch in
  // dynamicMeta: the generic `/(tag|tags)/([^/]+)` matcher reads this as
  // kind=tag, slug="interactions" and served crawlers
  // "Interactions — Tag | Queer Guide" plus a templated "Tag listing curated by
  // the LGBTQ+ community" description. Adding it to RESERVED_DETAIL_SLUGS
  // (functions/_lib/detail.ts) only stopped the hard 404 — the meta table is a
  // separate surface and still mis-titled the page.
  '/tags/interactions': {
    title: 'Drug Interaction Chart | Queer Guide',
    description:
      // No counts and no single source: both drift. The table has several
      // sources (see datasetJsonLd.ts), and this line once credited TripSit alone.
      'Which substances are dangerous to combine: a risk rating for each pair, credited to the harm-reduction or regulatory source that assessed it.',
  },
  // Same reason as /tags/interactions above: without an exact entry the
  // generic tag matcher would title this "Sti-guide — Tag".
  '/tags/sti-guide': {
    title: 'STI Guide: Transmission, Testing, Protection | Queer Guide',
    description:
      'How STIs spread, when a test can detect them, and which prevention method protects against which infection. A harm-reduction reference.',
  },
  '/tags/health': {
    title: 'LGBTQ+ Health Guides & Resources | Queer Guide',
    description:
      'Sexual health, chemsex, mental well-being and gender-affirming care. Find a guide, understand a chart or look for support.',
  },
  '/tags/sex-relationships': {
    title: 'Sex & Relationships: Well-being, Toys, Kink & BDSM | Queer Guide',
    description:
      'Sexual well-being, positions, advice, relationships, toys, kink and BDSM. Start with a topic or search the glossary.',
  },
  // This table also drives sitemap-static.xml (it enumerates the indexable keys
  // here), so an entry is what makes the page reachable by search at all — not
  // merely what titles it.
  '/competitions': {
    title: 'Drag Competitions, Pageants & Title Contests | Queer Guide',
    description:
      'Drag competition series, drag and transgender pageantry, gay titleholder contests and leather titles. Each type has its own page.',
  },
  // One entry per comparable type. This table also drives sitemap-static.xml,
  // so a category page missing here is invisible to search.
  '/competitions/drag-series': {
    title: 'Drag Competition Series: Every Season | Queer Guide',
    description:
      'Every season of the Drag Race franchises and the independent drag competition series, with winners, runners-up and an episode-by-episode placement grid.',
  },
  '/competitions/drag-kings': {
    title: 'Drag King Competitions | Queer Guide',
    description:
      'Drag king competitions: King of Drag and the San Francisco Drag King Contest, which has run since 1994.',
  },
  '/competitions/drag-pageants': {
    title: 'Drag Pageantry: Miss Gay America and Miss Continental | Queer Guide',
    description:
      'Drag pageantry systems: Miss Gay America since 1973 and Miss Continental since 1980, with every titleholder by year.',
  },
  '/competitions/trans-pageants': {
    title: 'Transgender Beauty Pageants | Queer Guide',
    description:
      'Transgender beauty pageants: Miss International Queen, Miss T World, Miss Star International and Miss Fabulous Thailand, with every titleholder by year.',
  },
  '/competitions/gay-titles': {
    title: 'Gay Titleholder Contests: Mr Gay World and Mr Gay Europe | Queer Guide',
    description:
      'Gay titleholder contests: Mr Gay World, Mr Gay Europe and Mr. Gay India, with every titleholder by year.',
  },
  '/competitions/leather-titles': {
    title: 'Leather and Fetish Titles: IML and MIR | Queer Guide',
    description:
      'Leather and fetish title contests: International Mr. Leather since 1979 and Mister International Rubber, with every titleholder by year.',
  },
  '/news': HUB_META['/news'],
  // Same two-surface split as /tags/interactions below: reserving `all` in
  // RESERVED_DETAIL_SLUGS (functions/_lib/detail.ts) stopped the hard 404, but
  // the meta table is separate and the generic `/(news)/([^/]+)` matcher kept
  // reading this as kind=news, slug="all". Measured on prod 2026-10-10 with a
  // Googlebot UA: the real archive page served "All — New | Queer Guide" plus
  // "All on Queer Guide — New listing curated by the LGBTQ+ community" — note
  // the stripped plural, which is the tell that a listing template produced it.
  '/news/all': {
    title: 'LGBTQ+ News Archive | Queer Guide',
    description:
      'Every LGBTQ+ news story Queer Guide has published, searchable and filterable by topic, place and date.',
  },
  '/podcasts': {
    title: 'LGBTQ+ Podcasts | Queer Guide',
    description:
      'Queer podcasts from around the world. History, politics, culture and community, with new episodes as they publish.',
  },
  '/donate': {
    title: 'Support Queer Guide | Donate',
    description:
      'Queer Guide is independent and community-led. Donations keep the platform free, ad-free and queer-owned.',
  },
  '/sitemap': {
    title: 'Sitemap | Queer Guide',
    description: 'A human-readable index of every public section of Queer Guide.',
  },
  '/claim-or-register': {
    title: 'Claim Ownership or Register a Listing | Queer Guide',
    description:
      'Learn how to request ownership of an existing listing or submit a new venue, organisation, event or product to Queer Guide for review.',
  },
  '/submit': {
    title: 'Submit a Venue, Event or Resource | Queer Guide',
    description:
      'Help grow the guide. Submit a venue, event, organization, or resource for the community to discover.',
  },
  '/feedback': {
    title: 'Send Feedback | Queer Guide',
    description:
      'Tell us what to fix, what to add, and what is missing. Your feedback shapes the guide.',
  },
  // P4.3 — /help is the live canonical for the crisis hub (HelpHotlines
  // renders both /help and /help/:country). /help-hotlines is the legacy
  // URL. It was never a React Router route, so "keeping it indexable" gave
  // it real meta but an SPA 404 body; it now 301s to /help from
  // public/_redirects and so can never reach this table.
  // 71 chars until 2026-10-11, against the 60 Google truncates at — on the
  // crisis page, where a cut-off title is worst. It went unchecked because
  // LENGTH_ENFORCED hand-listed '/support' as the support intent long after
  // INTENT_NAV moved it to '/help'; both lists are derived now, which is what
  // surfaced this. Description (125) was always in bounds and is unchanged.
  '/help': {
    title: 'LGBTQ+ Crisis Lines and Help Hotlines | Queer Guide',
    description:
      'Free, confidential LGBTQ+ help hotlines and crisis lines worldwide, organized by country. Verified, queer-affirming, ad-free.',
  },
  '/about-hub': {
    title: 'About Hub | Queer Guide',
    description:
      'Learn about Queer Guide — our mission, values, vision, press, and the team behind it.',
  },
  '/about': {
    title: 'About Queer Guide — Our Mission',
    description:
      "Why we built Queer Guide, who's behind it, and how the platform stays community-led and independent.",
  },
  '/contact': {
    title: 'Contact Queer Guide',
    description:
      'Get in touch with the Queer Guide team — partnerships, press, corrections, or just to say hi.',
  },
  '/vision': {
    title: 'Our Vision | Queer Guide',
    description:
      'A queer guide to the world — independent, community-led, and built to last. Read our long-term vision.',
  },
  '/values': {
    title: 'Our Values | Queer Guide',
    description:
      'Safety first, inclusivity by default, content over chrome. The values that guide every Queer Guide decision.',
  },
  '/press': {
    title: 'Press & Media | Queer Guide',
    description:
      'Press contact, usage guidelines, link snippets and a data badge for anyone writing about or linking to Queer Guide.',
  },
  '/blog': {
    title: "What's new on Queer Guide | Product updates",
    description:
      'See the latest Queer Guide releases, new features and improvements across the site.',
  },
  '/sustainability': {
    title: 'Sustainability at Queer Guide',
    description:
      'How Queer Guide thinks about climate, durability, and building a platform that lasts beyond a hype cycle.',
  },
  '/legal': {
    title: 'Legal Information | Queer Guide',
    description: 'Imprint, legal entity, and contact information for Queer Guide.',
  },
  '/terms': {
    title: 'Terms of Service | Queer Guide',
    description: 'The terms that govern your use of Queer Guide.',
  },
  '/privacy': {
    title: 'Privacy Policy | Queer Guide',
    description:
      'How Queer Guide collects, uses, and protects your data — written in plain language.',
  },
  '/cookies': {
    title: 'Cookie Policy | Queer Guide',
    description: 'How Queer Guide uses cookies and similar storage, and how you can opt out.',
  },
  '/dmca': {
    title: 'DMCA & Takedown Policy | Queer Guide',
    description:
      'How to report copyright infringement on Queer Guide and how we respond to takedown notices.',
  },
  '/code-licence': {
    title: 'Code Licence | Queer Guide',
    description: 'The source code of Queer Guide is free software under the GNU AGPL-3.0.',
  },
  '/data-licence': {
    title: 'Data and Content Licence | Queer Guide',
    description: 'What you may reuse from Queer Guide, and under which licence.',
  },
  '/trademarks': {
    title: 'Trademark Policy | Queer Guide',
    description: 'When you may use the Queer Guide name and logo.',
  },
  '/code-of-conduct': {
    title: 'Code of Conduct | Queer Guide',
    description:
      'How we treat each other in the Queer Guide community, and how to report a violation.',
  },
  '/security-policy': {
    title: 'Security Policy | Queer Guide',
    description: 'How to report a security vulnerability in Queer Guide privately.',
  },
  '/governance': {
    title: 'Governance | Queer Guide',
    description: 'Who decides what in the Queer Guide project, and how.',
  },
  '/contributing': {
    title: 'Contributing | Queer Guide',
    description: 'How to contribute code, data and translations to Queer Guide.',
  },
  '/accessibility': {
    title: 'Accessibility Statement | Queer Guide',
    description:
      'Queer Guide aims for WCAG 2.2 AA. Our current accessibility status, known gaps, and how to report issues.',
  },
  // Intent Router landing pages. Each targets a TASK query ("what to do tonight
  // gay berlin", "is it safe for gay travellers in qatar") rather than an
  // entity/category query, so they complement /venues, /events and /city/:slug
  // instead of competing with them. Canonical is the bare path — the middleware
  // strips the query string, so ?city= variants can never fan out into
  // thousands of thin near-duplicates.
  '/going-out': {
    title: 'Going Out — LGBTQ+ Bars, Clubs and Nightlife',
    description:
      'Where to go out tonight: queer bars, clubs, cafes and saunas, plus what is actually on, wherever you are.',
  },
  // /meet is linked from the mobile sheet and the search popover as the
  // Meet intent. It needs an explicit entry here so resolveMeta does not fall through to
  // DEFAULT_META, whose title is byte-identical to the homepage's, and
  // sitemap-static.xml (Object.keys(STATIC_ROUTE_META)) omitted it entirely.
  // The description tracks the page, which is now place-led: it opens on the
  // community spaces, groups and events where people actually gather, because
  // the member pool is 17 profiles and a matching-led page rendered empty for
  // every visitor. Promising "find friends, dates and travel buddies" here
  // while the page leads with venues is exactly the crawler/user divergence
  // this entry was originally added to fix.
  '/meet': {
    title: 'Meet queer people through shared plans',
    description:
      'Find queer travellers and locals for coffee, culture, a walk or an event. Make a small plan together.',
  },
  '/tags/rights-by-country': {
    title: 'LGBTQ+ Rights and Safety by Country',
    description:
      'Legal status for LGBTQ+ people in all 250 countries and territories: criminalisation, partnership recognition and equality scores.',
  },
  // Must be registered here, not just in src/routes.tsx: this map is both the
  // crawler's <head> source and what sitemap-static.xml enumerates, so a route
  // missing from it is served the homepage title and never listed.
  '/tags/rights-by-country/sources': {
    title: 'Where Our LGBTQ+ Rights Data Comes From',
    description:
      'The source, refresh cadence, coverage and known limits behind the legal status we publish for every country and territory.',
  },
  // Registered here and in STATIC_ROUTE_BODY: the body carries the weights as
  // text so a link-checker or citation reviewer sees them without running JS.
  '/tags/rights-by-country/methodology': {
    title: 'How the LGBTQ+ Equality Score Is Calculated',
    description:
      'Every weight in the Queer Guide equality score, the 0–100 range, the tier cutoffs, its known limits, and how to cite it.',
  },
  // Registered here, not only in src/routes.tsx: this map is both the crawler's
  // <head> source and what sitemap-static.xml enumerates.
  '/styleguide': {
    title: 'Editorial Styleguide and Tone of Voice',
    description:
      'How queer.guide writes: the voice rules, the terminology we use and avoid, and the reasons for both. The same standard our automated content pipelines are given.',
  },
  '/tags/rights-by-country/trans': {
    title: 'Trans Rights and Safety by Country',
    description:
      'Legal gender recognition worldwide, what changing a document costs, and TGEU’s record of documented anti-trans violence — kept separate, never combined into a score.',
  },
  // No '/support' entry: LocalizedRedirect to /help, same class as '/places'
  // above. It was additionally sampled in scripts/seo-check.mjs's Intent Router
  // block — stale, since the intent moved to /help — and that file's own comment
  // forbids both a redirect source and a noindex route there.
  // No '/shop' entry: it 301s to /marketplace at the edge. A meta entry for a
  // redirect source is dead code AND puts the URL in sitemap-static.xml (which
  // is Object.keys(STATIC_ROUTE_META).filter(isIndexable)), i.e. a sitemap that
  // advertises a redirect. routeMetaContract.test.ts fails on it.
  // Backfill (2026-08): these five are linked from nav, the mobile sheet or the
  // footer but had no entry here, so resolveMeta fell through to DEFAULT_META —
  // whose title is byte-identical to the homepage's — and sitemap-static.xml,
  // which is Object.keys(STATIC_ROUTE_META).filter(isIndexable), omitted them
  // entirely. A route missing from this table is invisible to the sitemap and
  // duplicates the homepage title; keep new public routes in sync with it.
  '/events/tours': {
    title: 'Tours | Queer Guide',
    description:
      'LGBTQ+ tours with destinations, departure dates, operators, prices and booking links.',
  },
  '/events/retreats': {
    title: 'LGBTQ+ Retreats | Queer Guide',
    description:
      'Queer yoga, wellness, nature and community retreats with dates, places, hosts, prices and booking links.',
  },
  '/events/cruises': {
    title: 'Gay and LGBTQ+ Cruises | Queer Guide',
    description:
      'Queer cruise sailings with ship, route, ports and the legal situation for LGBTQ+ travellers at every port of call.',
  },
  '/guides': {
    title: 'LGBTQ+ Guides, Lists and Quests | Queer Guide',
    description:
      'Editorial guides, curated lists and community quests for queer travel, nightlife, culture and local scenes worldwide.',
  },
  '/cities': {
    title: 'LGBTQ+ City Guides Worldwide | Queer Guide',
    description:
      'Queer city guides with rights and safety context, venues, events, neighborhoods and local history for cities worldwide.',
  },
  '/organizations': HUB_META['/organizations'],
  '/spots': HUB_META['/spots'],
  '/culture': {
    title: 'Queer Symbols and Their History | Queer Guide',
    description:
      'The pink triangle, lambda, labrys, green carnation, violets and other queer symbols: what each one means and when it came into use.',
  },
  '/days': {
    title: 'LGBTQ+ Awareness Days and Observances',
    description:
      'World AIDS Day, Trans Day of Remembrance, IDAHOBIT, Coming Out Day and other LGBTQ+ observances: dates by country and events near you.',
  },
  '/pride': {
    title: 'Pride Events and Parades by Year | Queer Guide',
    description:
      'Pride marches, parades and festivals around the world, listed by year with dates, host cities and what to expect.',
  },
  // The public community modules are outbound links in /meet's crawler
  // body (routeBody.ts), and all three fell through to DEFAULT_META — so the
  // body; without explicit metadata they each served the homepage
  // title. `resolveMeta` is an exact match; a parent entry does not cover
  // children.
  '/meet/groups': {
    title: 'LGBTQ+ Groups to Join — Local and Interest',
    description:
      'Local and interest-based LGBTQ+ groups you can join, from book clubs and hiking to professional networks and peer support.',
  },
  // /hub/friends and /hub/feed are signed-in Hub modules — personal surfaces
  // with nothing public to render — so they are noindexed in isIndexable()
  // below rather than given meta.
  // Remaining targets of STATIC_ROUTE_BODY links that resolved to DEFAULT_META.
  // A crawler body exists to give the bot somewhere to go next; sending it to
  // pages titled like the homepage defeats the point. (/travel/plan was one;
  // it now redirects to the trip finder on /travel.)
  '/marketplace/categories': {
    title: 'Shop LGBTQ+ Products by Category',
    description:
      'Every marketplace category in one place — books, apparel, art, home, beauty and gifts made for and about the LGBTQ+ community.',
  },
  // The makers index. It had NO entry until 2026-09-19, so `resolveMeta` — an
  // exact match — fell through to DEFAULT_META and the page served the
  // site-wide homepage title, competing with `/` on its own URL. Same defect
  // this file already records for the four `/people/*` matching modes.
  //
  // The description deliberately does NOT call these makers queer-owned. Only
  // 37 of the 871 approved brands carry an ownership label (4.2%, measured
  // 2026-09-19) — the same discipline as the `/marketplace` entry above, whose
  // comment puts it exactly right: ownership is a labelled property of the
  // brands we have actually checked, never an adjective for the whole shelf.
  '/marketplace/brands': {
    title: 'Shop LGBTQ+ Products by Maker',
    description:
      'Every maker whose products we list, A–Z. Queer ownership is labelled where we have verified it.',
  },
  '/wishlists': {
    title: 'LGBTQ+ Gift Wishlists to Share',
    description:
      'Build and share a wishlist of queer books, apparel, art and gifts, so the people buying for you know what you actually want.',
  },
};

const MAX_TITLE = 60;
const MAX_DESC = 155;

const truncate = (s: string, max: number) =>
  s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;

const titlecase = (s: string) =>
  s
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/Lgbtq\+?/i, 'LGBTQ+');

function dynamicMeta(pathname: string): RouteMeta | null {
  const culture = /^\/culture\/([^/?#]+)/.exec(pathname);
  if (culture) {
    const nice = titlecase(decodeURIComponent(culture[1]));
    return {
      title: truncate(`${nice} — Queer Visual Culture${TITLE_SUFFIX}`, MAX_TITLE),
      description: truncate(
        `Sources, dates, variants and connected histories for ${nice} in the Queer Guide Visual Culture Graph.`,
        MAX_DESC,
      ),
    };
  }

  // Glossary category pages, ahead of the generic matcher below — which would
  // otherwise read `/tags/c/health-wellness` as kind=tag, slug="c" and title
  // all 56 of them "C — Tag | Queer Guide". These URLs became indexable when
  // the category moved from a query param into the path.
  const category = /^\/tags\/c\/([^/?#]+)/.exec(pathname);
  if (category) {
    const nice = titlecase(decodeURIComponent(category[1]));
    return {
      title: truncate(`${nice} — LGBTQ+ Glossary${TITLE_SUFFIX}`, MAX_TITLE),
      description: truncate(
        `Every ${nice.toLowerCase()} term in the Queer Guide glossary, linked to the venues, events, people and news that use it.`,
        MAX_DESC,
      ),
    };
  }

  const competition = /^\/competitions\/types\/([^/?#]+)$/.exec(pathname);
  if (competition) {
    const name = titlecase(decodeURIComponent(competition[1]));
    return {
      title: truncate(`${name} Competitions${TITLE_SUFFIX}`, MAX_TITLE),
      description: truncate(
        `Explore ${name.toLowerCase()} competitions and title contests on Queer Guide.`,
        MAX_DESC,
      ),
    };
  }

  // Member profiles are keyed by uuid; title-casing it printed
  // "Dfec8c70 5b7d … — User". The page itself is noindex.
  if (/^\/users?\//.test(pathname)) {
    return {
      title: `Profile${TITLE_SUFFIX}`,
      description: 'A member profile on Queer Guide.',
    };
  }

  const match =
    /^\/(venue|venues|event|events|hotel|hotels|news|blog|personality|personalities|tag|tags|city|cities|country|countries|place|places|article)\/([^/?#]+)/.exec(
      pathname,
    );
  if (!match) return null;
  const [, kindRaw, slug] = match;
  const kind = kindRaw.replace(/s$/, '');
  const niceSlug = titlecase(decodeURIComponent(slug));
  const niceKind = titlecase(kind);
  return {
    title: truncate(`${niceSlug} — ${niceKind}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      `${niceSlug} on Queer Guide — ${niceKind} listing curated by the LGBTQ+ community.`,
      MAX_DESC,
    ),
  };
}

/** DB-driven identity defaults (site_branding). Absent fields fall back to the
 * compiled-in constants so a failed fetch reproduces today's output exactly. */
export type MetaOverrides = {
  default_title?: string;
  default_description?: string;
  og_image_url?: string;
};

export function resolveMeta(pathname: string, overrides?: MetaOverrides): RouteMeta {
  const clean = trimTrailingSlashes(pathname) || '/';
  const fallbackOg = overrides?.og_image_url ?? DEFAULT_OG_IMAGE;
  const exact = STATIC_ROUTE_META[clean];
  if (exact) return { ogImage: fallbackOg, ...exact };
  const dyn = dynamicMeta(clean);
  if (dyn) return { ogImage: fallbackOg, ...dyn };
  return {
    title: overrides?.default_title ?? DEFAULT_META.title,
    description: overrides?.default_description ?? DEFAULT_META.description,
    ogImage: fallbackOg,
  };
}

export function canonicalUrl(pathname: string): string {
  const clean = trimTrailingSlashes(pathname) || '/';
  return `${SITE_ORIGIN}${clean}`;
}

/**
 * Static sub-routes whose element is a client-side `<Navigate>` /
 * `LocalizedRedirect`, so the edge answers them 200 with React not yet run.
 *
 * They are also in RESERVED_DETAIL_SLUGS (functions/_lib/detail.ts) — they have
 * to be, or the edge would hard-404 them before the redirect could run — and
 * that reservation is exactly what left them visible to crawlers. Measured on
 * prod 2026-10-10 with a Googlebot UA, every one served the generic listing
 * template: /hotels/guides → "Guides — Hotel | Queer Guide", /news/all →
 * "All — New | Queer Guide" (note the stripped plural, which is the tell that a
 * `/(kind)/(slug)` matcher produced it rather than a real entry).
 *
 * Noindex is the fix here and a STATIC_ROUTE_META entry is NOT: sitemap-static.xml
 * is `Object.keys(STATIC_ROUTE_META).filter(isIndexable)`, so giving a redirect
 * source meta advertises it in the sitemap. Same call as `/shop` below, for the
 * same reason, and `routeMetaContract.test.ts` enforces it.
 *
 * EXACT paths, never a `^/venues/` prefix — that would deindex the whole venue
 * directory (~26k pages) to suppress ten stubs. `isIndexable` receives the
 * locale-stripped `basePath`, so `/de/venues/hotels` is covered too, which is
 * the localized gap an unprefixed `public/_redirects` rule cannot close.
 *
 * `/news/all` is deliberately ABSENT: it is a real page (NewsArchive), not a
 * redirect, and it keeps its own meta entry above.
 */
const CLIENT_REDIRECT_STUBS = new Set([
  '/tags/travel',
  '/travel/tours',
  '/travel/book',
  '/travel/plan',
  '/trips/discover',
  '/venues/events',
  '/venues/groups',
  '/venues/guides',
  '/venues/hotels',
  '/venues/leaderboard',
  '/venues/marketplace',
  '/venues/news',
  '/venues/passport',
  '/venues/resources',
  '/venues/travel',
  '/events/guides',
  '/news/me',
  // Not reserved detail slugs — these two are top-level LocalizedRedirects
  // (/places -> /travel, /support -> /help) that also carried STATIC_ROUTE_META
  // and a STATIC_ROUTE_BODY, so they were in sitemap-static.xml serving real
  // crawler copy at a URL that bounces every human. Both entries are deleted
  // above; this is the defensive layer, and it is what covers the localized
  // `/de/places` form an unprefixed public/_redirects rule cannot reach.
  '/places',
  '/support',
]);

export function isIndexable(pathname: string): boolean {
  // The public Meet pages have useful anonymous content. Every /hub module,
  // Feed included, is a signed-in workspace and stays noindex.
  const clean = trimTrailingSlashes(pathname) || '/';
  if (clean.startsWith('/marketplace/category/') && !MARKETPLACE_DEPARTMENT_META[clean])
    return false;
  if (new Set(['/meet/members', '/meet/groups', '/meet']).has(clean)) {
    return true;
  }
  if (CLIENT_REDIRECT_STUBS.has(clean)) return false;

  const noindex = [
    /^\/share\/(redirect-report|media-folder)(\/|$)/,
    /^\/links-workspace(\/|$)/,
    /^\/auth(\/|$)/,
    /^\/my-/,
    /^\/favorites(\/|$)/,
    /^\/admin(\/|$)/,
    /^\/profile(\/|$)/,
    /^\/settings(\/|$)/,
    // Query-shaped and personal surfaces: /search is an infinite parameter
    // space and private Hub modules contain no anonymous content. This suppresses
    // the crawler body injection for them (functions/_middleware.ts gates the
    // bot body on `indexable`), which is intended — there is nothing static to
    // serve — but it means neither may be added to ROUTES in
    // scripts/seo-check.mjs, whose botH1/botBodySize assertions would fail.
    /^\/search(\/|$)/,
    /^\/hub(\/|$)/,
    // One member's distress signal, and the member help page that explains it.
    /^\/sos(\/|$)/,
    // Meet is public, but its matching modes are sign-in or consent gated and
    // group detail pages have no crawler head (same class as /groups/:id).
    /^\/meet\/(dating|travel|nearby)(\/|$)/,
    /^\/meet\/groups\/[^/]+/,
    // One-time claim links: the last segment is a bearer token.
    /^\/claim\/[^/]+/,
    // Legacy People sources remain suppressed if middleware sees them before
    // their edge or client-side redirect runs.
    /^\/people(\/|$)/,
    // Private adult map, spot directory and opt-in dating discovery.
    /^\/cruising(\/|$)/,
    // The signed-in friends list. Nothing public to render, same class as /hub.
    /^\/community\/friends(\/|$)/,
    // Hanky entries name explicit adult scene meanings. They are available
    // only after Safe Mode is off and an 18+ affirmation, never to crawlers.
    /^\/culture\/hanky(?:-|\/|$)/,
    // /shop folded into /marketplace. public/_redirects 301s the whole subtree
    // at the edge, so this is the defensive second layer — it matters off
    // Cloudflare (dev, `vite preview`, e2e) and for localized `/de/shop`, which
    // the unprefixed edge rule cannot catch and which the router redirects only
    // after serving a 200. Now covers `/shop` itself as well as its children:
    // before the fold, the bare path was a real indexable page.
    /^\/shop(\/|$)/,
    // Dynamic routes with no crawler head in functions/_lib/detail.ts. Each
    // served the homepage or a slug-derived title at 200 for any slug, real or
    // not (measured 2026-11-22). Noindex until they get a resolver that can
    // tell a real row from a typo. /place is the landmarks route (6 rows).
    /^\/place\/[^/]+/,
    /^\/groups\/[^/]+/,
    /^\/news\/story\/[^/]+/,
    /^\/competitions\/types\/[^/]+/,
  ];
  return !noindex.some((r) => r.test(pathname));
}

export const SUPPORTED_LOCALES = [
  'en',
  'es',
  'fr',
  'de',
  'pt',
  'it',
  'ru',
  'zh',
  'ja',
  'ko',
  'ar',
] as const;
export const DEFAULT_LOCALE = 'en';

const LOCALE_RE = new RegExp(`^/(${SUPPORTED_LOCALES.join('|')})(/|$)`);

/**
 * Splits a pathname into its locale prefix and the locale-agnostic base path.
 * The default-locale ("en") version of any URL has no prefix; all other
 * locales prefix their two-letter code, per src/routes.tsx (LocaleRouter).
 */
export function splitLocale(pathname: string): { locale: string; basePath: string } {
  const match = pathname.match(LOCALE_RE);
  if (!match) return { locale: DEFAULT_LOCALE, basePath: pathname };
  const locale = match[1];
  const basePath = pathname.slice(match[0].length - (match[2] === '/' ? 1 : 0)) || '/';
  return { locale, basePath };
}

/**
 * True when a path's FIRST segment is a supported locale code.
 *
 * `splitLocale` strips exactly one prefix, so a doubled URL like
 * `/fr/fr/places` parses as locale `fr` + basePath `/fr/places` — a basePath
 * that is not a real route but is also not a detail path, so nothing 404-ed it
 * and the SPA shell was served at HTTP 200. That mattered because the shell is
 * then treated as indexable and emits an hreflang alternate for all 11
 * locales, every one of them carrying the stray segment: `/fr/fr/places`
 * advertises `/es/fr/places`, `/it/fr/places`, … So each bad URL minted ten
 * more and kept them alive in crawler queues indefinitely. Measured on the
 * production error board: the original double-prefix producer was fixed in
 * 0b3a2545b (2026-08-16) and every same-locale fingerprint pre-dates it, yet
 * cross-locale ones kept appearing afterwards — those are this fan-out, not
 * the old bug.
 *
 * No real route has a two-letter locale code as its first segment, so a
 * doubled prefix is always junk and is safe to hard-404.
 */
export function startsWithLocale(pathname: string): boolean {
  return LOCALE_RE.test(pathname);
}

/**
 * Builds the absolute URL for a given (locale, basePath) pair. The default
 * locale gets no prefix; any other locale gets `/{code}`.
 */
export function localizedUrl(locale: string, basePath: string): string {
  const clean = trimTrailingSlashes(basePath) || '/';
  if (locale === DEFAULT_LOCALE) return `${SITE_ORIGIN}${clean}`;
  return `${SITE_ORIGIN}/${locale}${clean === '/' ? '' : clean}`;
}
