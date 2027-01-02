import { SUPERSEDED_SALON_PHOTO } from '../../src/lib/tags/tagFigureVisibility';
import { boundArticleBody, cleanContent, cleanExcerpt } from '../../src/utils/htmlDecode';
import { newsOriginalPage } from '../../src/lib/newsOriginalPage';
import {
  marketplaceBrandDescription,
  marketplaceDepartmentLink,
  listingIndexable,
  INDEXABLE_LISTING_RATINGS,
} from '../../src/lib/seoMeta';
export { listingIndexable } from '../../src/lib/seoMeta';
/**
 * Detail-route SSR for crawlers. Pattern-matches the pathname to a content
 * type, fetches the matching row from Supabase, and produces:
 *   - per-route <title> + <meta name="description">
 *   - <h1> + body content for #root injection (bot UA only)
 *   - schema.org JSON-LD for the head
 *
 * If the row isn't found or Supabase isn't configured, returns null and the
 * middleware falls back to the slug-derived static fallback in routeMeta.ts.
 */
import { fetchRows, fetchDirectoryMergePointer, type Env } from './sitemap';
import { DirectoryUnavailable, isDirectoryTable } from './directoryVisibility';
import { spotsCanonical } from './spots';
import { HELP_COUNTRY_RE, helpCountryDetail } from './helpCountry';
import {
  glossaryHref,
  segmentGlossaryText,
  type FindGlossaryLinksOptions,
  type GlossaryLinkTerm,
} from '../../src/lib/glossaryLinks';
import { getGlossaryVocabulary } from './glossaryVocabulary';
import { SITE_ORIGIN, DEFAULT_OG_IMAGE, localizedUrl, type RouteMeta } from './routeMeta';
import {
  eventState,
  eventStateLabel,
  eventStatusLd,
  eventDateAvailable,
} from '../../src/lib/eventStatus';
export { eventStatusLd };
import { safeOgImage } from './safeOgImage';
import { openingHoursSpecification, openingHoursText } from './venueHours';
import { categoryLabel, categoryLabelTitle } from './categoryLabels';
import { buildProfileUrl, normalizeHandle, socialSameAs } from '../../src/lib/social/registry';
import { cityOrCountryHeroUrl, destinationHeroPreload } from './heroPreload';
import { organizationMeta, type OrganizationMetaSource } from '../../src/lib/organizationMeta';
import { TITLE_SUFFIX } from '../../src/lib/siteTitle';
import { descriptionSummary } from '../../src/lib/descriptionText';
import { isCityCentroid } from '../../src/lib/eventCoordinates';
import { isAgendaqIndexedSchedule } from '../../src/lib/agendaqSchedule';
import {
  eventBoundCalendarDay,
  eventBoundIsDateOnly,
  eventBoundMachineDate,
  formatExpectedMonth,
  type EventDateBound,
} from '../../src/lib/eventDatePrecision';
import { hookWithCurrentLegalYear } from '../../supabase/functions/_shared/rights/hook-year';
import { trimTrailingSlashes } from '../../src/lib/trimTrailingSlashes';
import { isAdminOnlyClosedVenue } from '../../src/lib/venueClosureLabel';
import { publicVenueDiscoveryFilter } from './venueDiscovery';
import { cleanAuthor } from '../../src/utils/htmlDecode';
import {
  formatAddressInline,
  formatStreetLine,
  hasStructuredAddress,
  type AddressParts,
} from '../../src/lib/addressFormat';

export type DetailResult = {
  meta: RouteMeta;
  body: string;
  jsonLd: string;
  /**
   * Per-row indexability (P1.1). When false, the middleware emits a
   * <meta name="robots" content="noindex,nofollow"> and skips hreflang
   * alternates. Source: the row's seo_indexable column (default true).
   */
  indexable?: boolean;
  /**
   * Extra <link rel="preload"> tags for the document head — today only the
   * destination hero image (see heroPreload.ts). Applies to human visitors as
   * much as crawlers: it is a loading hint, not content.
   */
  preloads?: string[];
  /** og:type for the page; the middleware defaults to 'website'. */
  ogType?: 'website' | 'article' | 'profile' | 'product';
  /**
   * Canonical path when it is not the requested one. /spots/:slug renders the venue or
   * organisation page but must declare /venues/:slug or /organizations/:slug canonical until
   * the spots redirect switch, so the new URL adds no duplicate for search engines.
   */
  canonicalPath?: string;
  /**
   * Locales whose description is actually translated on this row. A non-empty
   * list opts the page into per-locale canonicals and hreflang (the middleware
   * otherwise canonicalises every locale URL to the English page).
   */
  translatedLocales?: string[];
  /** A live event-only place lookup cannot be stored as a stale directory receipt. */
  liveDirectoryPlace?: boolean;
};

/** Translated description for `locale`, plus every locale the row carries. */
function descriptionTranslation(
  row: Record<string, unknown>,
  locale: string | null | undefined,
): { text: string | null; locales: string[] } {
  const map = row.description_i18n;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { text: null, locales: [] };
  const entries = Object.entries(map as Record<string, unknown>).filter(
    ([l, v]) => l !== 'en' && typeof v === 'string' && v.trim() !== '',
  ) as Array<[string, string]>;
  const own = entries.find(([l]) => l === locale);
  return { text: own ? own[1].trim() : null, locales: entries.map(([l]) => l) };
}

const MAX_TITLE = 60;

/** Mirrors STATUS_LABEL in src/components/tags/TagLegalSource.tsx. A repeal
 *  marker is not decoration — "adopted 1993" alone is a wrong claim about what
 *  the law is today, and the crawler view must not make it. */
const LAW_STATUS_LABEL: Record<string, string> = {
  in_force: 'In force',
  repealed: 'Repealed',
  superseded: 'Superseded',
  partially_invalidated: 'In force, partly struck down',
};
const MAX_DESC = 155;

/**
 * Safety layer — a high-risk-country (safety_gated) venue/event must never leak
 * its content to crawlers via the bot-prerender path. We return a non-null,
 * `indexable:false` result with NO entity-specific meta/body/JSON-LD: the
 * middleware then emits noindex,nofollow and injects nothing identifying, while
 * the SPA still mounts for humans and shows the GatedDetailFallback sign-in gate.
 * Returning null is wrong here — the middleware hard-404s a null detail on a
 * detail path, which would break the human sign-in gate.
 */
function gatedDetailResult(): DetailResult {
  return {
    meta: {
      title: `Sign in to view${TITLE_SUFFIX}`,
      description: 'This content is only available to signed-in members on Queer Guide.',
      ogImage: safeOgImage(DEFAULT_OG_IMAGE),
    },
    body: '<main data-prerendered="bot-ua"><p>This content is only available to signed-in members.</p></main>',
    jsonLd: '',
    indexable: false,
  };
}

/**
 * Distinguish a genuinely-missing slug from a gated row the PostgREST key can't
 * see. On prod the Pages function reads with the anon key, so RLS hides a gated
 * venue/event → fetchOne returns null and the middleware would hard-404
 * (wrong: the place exists, the user just needs to sign in). The anon-callable
 * boolean RPC `gated_entity_exists` reports existence without leaking any row
 * data, so we can return a non-null gated placeholder instead — which lets the
 * middleware serve the SPA shell (humans get the GatedDetailFallback sign-in
 * gate) while bots still receive noindex + no real content.
 *
 * `tag` is gated for a different reason than the places above — sensitive prose
 * no human has reviewed, not a criminalising jurisdiction — but the question
 * this asks is the same one: does a row exist here that anon RLS hides?
 */
async function isGatedEntity(
  env: Env,
  entityType: 'venue' | 'organization' | 'event' | 'milestone' | 'guide' | 'tag',
  slug: string,
): Promise<boolean> {
  if (!env.SUPABASE_URL) return false;
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_ANON_KEY;
  if (!key) return false;
  try {
    const res = await fetch(
      `${trimTrailingSlashes(env.SUPABASE_URL)}/rest/v1/rpc/gated_entity_exists`,
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ p_entity_type: entityType, p_slug: slug }),
      },
    );
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch {
    return false;
  }
}

/**
 * Cuts a string to max chars. Prefers a sentence boundary inside the last
 * 30 chars before the limit so descriptions don't end mid-thought; falls
 * back to a word boundary + ellipsis when no sentence end is found.
 * P2.7 of the SEO remediation.
 */
const truncate = (s: string, max: number) => {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const lookbehind = head.slice(Math.max(0, head.length - 30));
  // Sentence-end punctuation followed by whitespace or string end.
  const idx = lookbehind.search(/[.!?](?=\s|$)/);
  if (idx >= 0) {
    const cut = head.length - 30 + idx + 1;
    return head.slice(0, cut);
  }
  const wordCut = head.slice(0, max - 1).replace(/\s+\S*$/, '');
  return `${wordCut}…`;
};

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeJsonLd = (s: string) =>
  s.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

const renderLd = (obj: unknown) =>
  `<script type="application/ld+json">${escapeJsonLd(JSON.stringify(obj))}</script>`;

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, '');
const collapseWs = (s: string) => s.replace(/\s+/g, ' ').trim();

const stringField = (row: Record<string, unknown>, k: string): string | undefined => {
  const v = row[k];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
};
/** Match the client projected date label; never expose an internal calendar anchor. */
function expectedMonthLabel(row: Record<string, unknown>): string {
  const start = stringField(row, 'start_date');
  return start && !Number.isNaN(new Date(start).getTime())
    ? `Expected ${formatExpectedMonth(start)}`
    : 'Date not yet confirmed';
}

/** Supabase crawler projections return precision as flat aliases. Use the same
 * pure per-bound calendar contract as the client rather than reimplementing it. */
function eventDateBounds(row: Record<string, unknown>) {
  return {
    start_date: stringField(row, 'start_date'),
    end_date: stringField(row, 'end_date'),
    timezone: stringField(row, 'timezone'),
    field_provenance: {
      start_date: { precision: row.start_date_precision, time_status: row.start_time_status },
      end_date: { precision: row.end_date_precision },
    },
  };
}
const eventDateField = (row: Record<string, unknown>, key: EventDateBound): string | undefined =>
  eventBoundMachineDate(eventDateBounds(row), key);
const numField = (row: Record<string, unknown>, k: string): number | undefined => {
  const v = row[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};
const arrayField = (row: Record<string, unknown>, k: string): unknown[] | undefined => {
  const v = row[k];
  return Array.isArray(v) ? v : undefined;
};

/**
 * Split prose into paragraphs, then collapse whitespace INSIDE each one.
 *
 * The order is the whole point. This used to call `collapseWs` first, which
 * rewrites every `\n` to a single space, so neither arm of the split could ever
 * match and every crawler-facing detail page — all 13 call sites below — served
 * its prose to Googlebot as one undifferentiated `<p>`. Measured on prod before
 * the fix: 4,558 `events.description`, 240 `unified_tags.long_description`,
 * 150 `cities.description` and 7/7 `guides.intro_md` rows carry blank-line
 * paragraph breaks that were being flattened.
 *
 * CRLF is normalised FIRST, and that is not cosmetic. `[ \t]*` does not match
 * `\r`, so on a `\r\n` row the lookbehind arms below see `\r` immediately
 * before the `\n` and never fire — 61 of the 189 newline-bearing
 * `venues.description` rows and 19 `events.description` rows are CRLF, so
 * without this line a third of the venue corpus keeps the exact bug this
 * function exists to fix. (`\n\s*\n` is unaffected: `\s` matches `\r`.)
 *
 * Three arms, all measured against the live corpus rather than assumed:
 *
 *  - a blank line. Unambiguous.
 *  - a SINGLE newline that follows sentence-terminal punctuation. Entire
 *    content types separate paragraphs this way and never use a blank line:
 *    106 of 175 `queer_villages.history` rows contain `\n` and ZERO contain
 *    `\n\n`, so the blank-line arm alone leaves every village history page a
 *    single block. Same shape on 858 `cities.description` rows.
 *  - a SINGLE newline whose next line opens with a capital or a digit, where
 *    the current line does not end in a comma or semicolon. This is the events
 *    corpus, which writes headings and timetables with no terminal punctuation
 *    at all: `Zugänglichkeit` / `Code of Conduct` / `Türöffnung: 21 Uhr` /
 *    `23.15h - Milky Diamond` ⏎ `23.30h - Sado Opera`. Without it 1,906 such
 *    line breaks in `events.description` render as one run-on paragraph.
 *
 * Every condition here removes a measured defect, none is a guess:
 *
 *  - Requiring punctuation OR a capitalised next line is what keeps a
 *    hard-wrapped sentence intact. A bare `\n+` split produced 22 broken
 *    sentences in a 1,182-row sample (German event copy, verse, Wikipedia list
 *    runs); this rule produces 0 across the same corpus. All 25 hand-read
 *    samples of what the third arm adds are headings, timetable lines or new
 *    sentences.
 *  - The comma/semicolon exclusion exists because of one row:
 *    `…in the City of Salford in Greater Manchester, England,` ⏎
 *    `3 miles (4.8 km) west of Salford city centre…`, which is one sentence.
 *    Keep the class NARROW — an earlier draft also excluded `+ / -` and so
 *    re-glued `Must be 19+`, bare URLs ending in `/`, and `-----` separators.
 *  - The digit half of the lookahead is worth 294 splits, 293 of them
 *    timetables. Its one bad split is `…Gramercy Theater (127 East` ⏎
 *    `23rd Street)`. An "unclosed `(` means continuation" rejoin was written to
 *    catch it and MEASURED TO BE NET-NEGATIVE — 3 fragments in 24,498 carry an
 *    unclosed paren, so it would fix that one and wrongly glue the other two.
 *    Known, measured, left alone; do not re-add it without re-measuring.
 *
 * The old `(?<=[.!?])\s{2,}` sentence-gap arm is deliberately NOT revived. It
 * was dead code, and reviving it fragments a paragraph at every typewriter-style
 * double space after a full stop — 110 `venues.description`, 117
 * `cities.description` and 35 `events.description` rows, all of them running
 * text ("…was 60 at the 2000 census.  The area is named for…").
 *
 * ONE splitter, because the copy is exactly what went wrong. `paragraphsHtmlLinked`
 * below shipped with an older `collapseWs(...)`-then-split body; when the fix
 * above landed the two auto-merged with NO conflict, and since all 13 call sites
 * render through the linked variant, the everything-in-one-`<p>` bug would have
 * come straight back under a green diff. Both now share `splitParagraphs`.
 *
 * Each returned paragraph is already whitespace-collapsed, so no `\n` survives
 * inside one — `paragraphsHtmlLinked` relies on that to rejoin them safely.
 */
type ProseBlock = { heading: boolean; text: string };

/** Marks a paragraph that came from an HTML heading; never survives rendering. */
const HEADING_MARK = '\u0001';

/**
 * HTML BODIES KEEP THEIR BLOCKS. ~5k `unified_tags.long_description` rows are
 * stored as `<p>…</p><h2>…</h2><p>…</p>` with NO newline between elements, so
 * stripping tags alone glued every heading onto the sentences either side of
 * it — Googlebot read "…dangerous overdose.Overdose is a medical emergencyDo
 * not mix G…" on /tags/ghb while the SPA showed real headings. Headings become
 * their own block (rendered `<h2>`), and `<p>`/`<br>` become breaks, before
 * the plain-text rules below run; a body with no tags is untouched.
 */
function splitParagraphs(text: string): ProseBlock[] {
  const blocked = text
    .replace(
      /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]\s*>/gi,
      (_, inner: string) => `\n\n${HEADING_MARK}${collapseWs(stripHtml(inner))}\n\n`,
    )
    .replace(/<\/?p\b[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n');
  return stripHtml(blocked)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n|(?<=[.!?:"'’”)\]])[ \t]*\n|(?<=[^\s,;])[ \t]*\n[ \t]*(?=[\p{Lu}0-9])/u)
    .map(collapseWs)
    .map((p) =>
      p.startsWith(HEADING_MARK)
        ? { heading: true, text: collapseWs(p.slice(1)) }
        : { heading: false, text: p },
    )
    .filter((b) => b.text);
}

export function paragraphsHtml(text: string): string {
  return splitParagraphs(text)
    .map((b) => (b.heading ? `<h2>${escape(b.text)}</h2>` : `<p>${escape(b.text)}</p>`))
    .join('\n      ');
}

/**
 * `paragraphsHtml`, with the glossary terms the prose mentions turned into
 * links to `/tags/:slug`.
 *
 * WHY THE LINKS ARE NOT SIMPLY STORED IN THE PROSE COLUMN: this function's
 * sibling above is the reason. `stripHtml` would delete any `<a>` a migration
 * wrote into the column and `escape` would neutralise whatever survived, so a
 * stored anchor is invisible to exactly the audience it was written for. The
 * vocabulary is read at render time instead, which also means a term that is
 * later merged, deprecated or un-reviewed stops linking rather than rotting
 * into a dead anchor — `unified_tags` keeps 5,802 deprecated and 144 merged
 * rows at their old slugs.
 *
 * The escaping contract is unchanged and load-bearing: source text is ONLY ever
 * emitted through `escape()`, and the `href` is built from the vocabulary's own
 * slug, never from anything in the document. No source text can become markup.
 *
 * `docs/SEO.md`'s cloaking rule requires this set to be a subset of what a
 * human sees, which is why the span decisions come from the same
 * `src/lib/glossaryLinks.ts` the SPA uses rather than a second implementation.
 *
 * PARAGRAPHS COME FROM `splitParagraphs`, the same splitter `paragraphsHtml`
 * uses — never a second copy of that regex. Every call site renders through this
 * function, so a stale copy here silently reverts the paragraph fix for all 13
 * of them, which is exactly what a no-conflict auto-merge nearly shipped.
 *
 * The matcher then runs ONCE over the whole document (paragraphs rejoined by a
 * blank line) rather than per paragraph, so first-mention-only and the
 * per-document cap mean what they say instead of being multiplied by the
 * paragraph count. Rejoining is unambiguous because `splitParagraphs` has
 * already collapsed whitespace inside each paragraph, so the only `\n` in the
 * joined string are the ones added here.
 */
export function paragraphsHtmlLinked(
  text: string,
  vocabulary: readonly GlossaryLinkTerm[],
  options: FindGlossaryLinksOptions = {},
): string {
  if (vocabulary.length === 0) return paragraphsHtml(text);

  const blocks = splitParagraphs(text);
  if (blocks.length === 0) return '';
  // Headings are never linked — the SPA's TagWikiContent skips H1-H6 — so the
  // matcher sees prose only, and first-mention-only counts prose only too.
  const paras = blocks.filter((b) => !b.heading).map((b) => b.text);
  const segments = segmentGlossaryText(paras.join('\n\n'), vocabulary, options);

  const paragraphs: string[][] = [[]];
  const push = (html: string) => paragraphs[paragraphs.length - 1].push(html);

  for (const segment of segments) {
    if (segment.kind === 'link') {
      // `data-glossary-link` mirrors the SPA's attribute and is what lets a test
      // tell an INLINE prose link from the nav and rail links on the same page —
      // without it "no bad inline link" is indistinguishable from "no inline
      // links at all".
      push(
        `<a href="${escape(glossaryHref(segment.slug))}" data-glossary-link="${escape(segment.slug)}">${escape(segment.text)}</a>`,
      );
      continue;
    }
    // Only the joins above can produce a blank line here, so this splits on
    // exactly the paragraph boundaries `splitParagraphs` already decided.
    const parts = segment.text.split('\n\n');
    parts.forEach((part, i) => {
      if (i > 0) paragraphs.push([]);
      if (part) push(escape(part));
    });
  }

  // One body per prose block, in order: every block is non-empty after
  // `collapseWs`, so no group here can come out empty.
  const bodies = paras.length ? paragraphs.map((parts) => parts.join('').trim()) : [];
  let next = 0;
  return blocks
    .map((b) => (b.heading ? `<h2>${escape(b.text)}</h2>` : `<p>${bodies[next++] ?? ''}</p>`))
    .join('\n      ');
}

/**
 * The content carrying a tag, as crawlable links, for the tag page's bot body.
 *
 * `cityDetail` has listed its venues and events since 20260910 — the "two-hop
 * payoff" docs/SEO.md names — while `tagDetail` listed nothing at all, so the
 * glossary was a leaf in the crawl graph. The SPA equivalent, `TagLinkedContent`
 * over `get_tag_linked_content`, has rendered real anchors for months; this is
 * the same relationships served to a crawler that does not run JS. Per the
 * cloaking rule the bot set must be a SUBSET of the human one, which is why
 * this covers three of that component's four types and never more.
 *
 * EVERY visibility predicate below is mandatory and none is a duplicate of an
 * RLS policy: `fetchRows` authenticates with the service role, which bypasses
 * RLS entirely. The gates are copied verbatim from the sitemap generators so
 * the two cannot disagree about what is publishable — dropping
 * `safety_gated=eq.false` alone would publish venues in criminalising countries
 * to anonymous crawlers.
 */
async function tagLinkedContentHtml(env: Env, tagId: string, tagName: string): Promise<string> {
  // `unified_tag_assignments` is polymorphic — no FK per type — so PostgREST
  // embedding is not available and each type costs an id lookup plus a gated
  // fetch. Assignment ids are over-fetched because the gates below reject some.
  const ASSIGNMENT_FETCH = 60;
  const RENDER_LIMIT = 10;
  const today = new Date().toISOString().slice(0, 10);

  const idsFor = async (entityType: string): Promise<string[]> => {
    // Order by entity_id, never fetchRows' default id: the (tag_id, entity_id,
    // entity_type) unique index then answers it directly. Ordered by id, Postgres
    // walked the primary key and filtered. For `drag` (10 venues among 545k
    // assignments) that took 23 s, hit PostgREST's 8 s timeout, and held every
    // /tags/drag document for 8 s. Measured 2026-12-11: 23 s → 16 ms.
    const rows = await fetchRows(
      env,
      'unified_tag_assignments',
      'entity_id',
      `tag_id=eq.${tagId}&entity_type=eq.${entityType}`,
      ASSIGNMENT_FETCH,
      'entity_id.asc',
    ).catch(() => []);
    return rows.map((r) => stringField(r, 'entity_id')).filter((v): v is string => Boolean(v));
  };

  const gated = async (
    entityType: string,
    table: string,
    select: string,
    filter: string,
  ): Promise<Record<string, unknown>[]> => {
    const ids = await idsFor(entityType);
    if (ids.length === 0) return [];
    return fetchRows(env, table, select, `id=in.(${ids.join(',')})&${filter}`, RENDER_LIMIT).catch(
      () => [],
    );
  };

  const [venues, events, news] = await Promise.all([
    gated('venues', 'venues', 'name,slug', publicVenueDiscoveryFilter()),
    gated(
      'event',
      'events',
      'title,slug,start_date',
      `slug=not.is.null&seo_indexable=eq.true&status=not.in.(cancelled,unconfirmed)&start_date=gte.${today}&safety_gated=eq.false&duplicate_of_id=is.null&order=start_date.asc`,
    ),
    gated(
      'news',
      'news_articles',
      'title,slug',
      'slug=not.is.null&seo_indexable=eq.true&duplicate_of_id=is.null&content=not.is.null&archived_at=is.null',
    ),
  ]);

  const list = (
    rows: Record<string, unknown>[],
    prefix: string,
    titleKey: string,
    heading: string,
  ): string => {
    const items = rows
      .map((r) => ({ title: stringField(r, titleKey), slug: stringField(r, 'slug') }))
      .filter((r) => r.title && r.slug)
      .map((r) => `<li><a href="${prefix}${escape(r.slug!)}">${escape(r.title!)}</a></li>`)
      .join('\n        ');
    return items
      ? `<section><h2>${escape(heading)}</h2><ul>\n        ${items}\n      </ul></section>`
      : '';
  };

  return [
    list(venues, '/venues/', 'name', `Places tagged ${tagName}`),
    list(events, '/events/', 'title', `Upcoming events tagged ${tagName}`),
    list(news, '/news/', 'title', `Reporting tagged ${tagName}`),
  ]
    .filter(Boolean)
    .join('\n      ');
}

async function fetchOne(env: Env, table: string, slugCol: string, slug: string, select: string) {
  const rows = await fetchRows(env, table, select, `${slugCol}=eq.${encodeURIComponent(slug)}`, 1);
  return rows[0] ?? null;
}

// A `slugify` helper lived here, and its only caller shape was building a city
// link out of the free-text `city` column. It is DELETED rather than kept for
// reuse: it is the footgun this change exists to remove, and the next person
// needing "a slug from a name" would reach for it and reintroduce `z-rich`.
// Resolve a slug through the row's FK — publishableCitySlug below — never by
// transforming a display name.

/**
 * The linked city's OWN slug, or null. Never derived from the city's name.
 *
 * `slugify` here is `toLowerCase().replace(/[^a-z0-9]+/g,'-')` — no
 * transliteration, no trim — so "Zürich" becomes `z-rich` and
 * "Wilmington (Long Beach)" becomes `wilmington-long-beach-`. Measured
 * 2026-09-10 on the crawler bodies of the three types that emit a city link:
 *
 *   venues  9,293 of 23,077 (40.3%) linked to a slug no city row has
 *   events    517 of  2,972 (17.4%)
 *   hotels     80 of    323 (24.8%)
 *
 * …plus 636 venues that linked to a city which EXISTS BUT IS THE WRONG PLACE:
 * every venue in Victoria, BC pointed at Victoria, SEYCHELLES, and Grad Hvar
 * (Croatia) at a French commune. That is the same-name-city collision class
 * recorded in CLAUDE.md, reached through a link instead of a resolver — and it
 * is worse than a 404, because a wrong-but-live link looks correct to everyone.
 *
 * Returning null (no link at all) is the deliberate answer for the ~2,500 rows
 * with no usable city_id. A missing link costs a crawl path; a wrong one sends
 * a reader to another country.
 */
export function publishableCitySlug(row: Record<string, unknown>): string | null {
  const c = (row.cities ?? null) as Record<string, unknown> | null;
  if (!c) return null;
  if (typeof c.slug !== 'string' || c.slug.length === 0) return null;
  if (c.seo_indexable !== true) return null;
  if (c.duplicate_of_id != null) return null;
  if (c.shell_status === 'ghost' || c.shell_status === 'merged') return null;
  return c.slug;
}

/** The `<li>` city link for a crawler nav, or '' when there is no safe target. */
export function cityLinkItem(
  row: Record<string, unknown>,
  cityText: string | null | undefined,
): string {
  const slug = publishableCitySlug(row);
  if (!slug) return '';
  return `<li><a href="/city/${encodeURIComponent(slug)}">More in ${escape(cityText ?? slug)}</a></li>`;
}

/**
 * Opening hours for the crawler body, or null.
 *
 * Reads `hours.display` and NOTHING else. Measured 2026-09-10: 609 of the
 * 23,664 publishable venues carry hours, and all 609 share one shape —
 * `{display, open_now, popular, regular}` — where `display` is already a human
 * string ("Mon-Thu 11:00-23:00; Fri-Sat 11:00-24:00; Sun 11:00-23:00").
 *
 * The first version of this function walked `monday`..`sunday` keys. ZERO rows
 * have such a key, so it was dead code that rendered nothing on every page —
 * and it looked like it worked, because the section simply never appeared.
 *
 * `open_now` is deliberately ignored: it is a boolean frozen at scrape time, so
 * publishing it would state "open now" to a reader at an arbitrary later moment.
 * `regular`/`popular` are ignored too — they encode close as "+0000" for
 * after-midnight, which reads as a real time and is not one.
 *
 * Coverage is 2.6% of venues. Small, but it is real data already fetched and
 * previously discarded; it is not a fix for the 11,302 empty descriptions.
 */
export function formatHoursForCrawler(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const display = (raw as Record<string, unknown>).display;
  if (typeof display !== 'string') return null;
  const text = display.trim();
  if (!text || text.length > 300) return null;
  return text.endsWith('.') ? text : `${text}.`;
}

/**
 * Third-party ratings on ONE scale (out of 5). Foursquare rates out of 10 and
 * TripAdvisor out of 5; averaging them raw published "8.7" as a 5-point rating.
 * tomtom_rating is not read: TomTom's search API has no review rating, and the
 * column only ever held search scores (cleared in 99991798811038).
 */
export function venueRatingOutOf5(
  row: Record<string, unknown>,
): { value: number; sources: number } | null {
  const fsq = numField(row, 'foursquare_rating');
  const ta = numField(row, 'tripadvisor_rating');
  const ratings = [fsq === undefined ? undefined : fsq / 2, ta].filter(
    (n): n is number => n !== undefined && n >= 0 && n <= 5,
  );
  if (ratings.length === 0) return null;
  return { value: ratings.reduce((a, b) => a + b, 0) / ratings.length, sources: ratings.length };
}

/** " · Rated 4.2/5 from 2 sources." or ''. */
function aggregateRatingSentence(row: Record<string, unknown>): string {
  const r = venueRatingOutOf5(row);
  if (!r) return '';
  return ` · Rated ${r.value.toFixed(1)}/5 from ${r.sources} source${r.sources === 1 ? '' : 's'}.`;
}

// Venues

async function venueDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  // duplicate_of_id=is.null: a merged venue's dropped row still exists at its
  // old slug (merge_venues doesn't delete it) — exclude it so the caller's
  // !detail check falls through to resolveSlugRedirect instead of rendering
  // the stale duplicate's own content forever.
  const rows = await fetchRows(
    env,
    'venues',
    // cities(...) is embedded so the city LINK can use the city's real slug.
    // The body used to link `/places/${slugify(city_text)}`, and slugify here is
    // `toLowerCase().replace(/[^a-z0-9]+/g,'-')` — no transliteration, no trim —
    // so "Zürich" became `z-rich` and "Wilmington (Long Beach)" became
    // `wilmington-long-beach-`. Measured 2026-09-10 across the 23,077 indexable
    // venues carrying a city: 9,293 (40.3%) linked to a slug no city row has,
    // and a further 636 linked to a city that EXISTS BUT IS THE WRONG PLACE —
    // every venue in Victoria, BC pointed at Victoria, SEYCHELLES, and Grad Hvar
    // (Croatia) at a French commune. That is the same-name-city collision class
    // recorded in CLAUDE.md, reached through a link rather than a resolver.
    'name,slug,description,address,street,house_number,address_extra,city,city_id,state,country,postal_code,latitude,longitude,phone,website,social_links,instagram,images,category,venue_subtype,foursquare_rating,tripadvisor_rating,tripadvisor_review_count,price_range,hours,updated_at,safety_gated,review_status,seo_indexable,closure_status,closed_at,cities(slug,seo_indexable,duplicate_of_id,shell_status),countries(code)',
    // review_status=neq.archived: preserve the explicit SPA archived filter
    // alongside native directory RLS;
    // without it every soft-archived venue kept serving full meta + JSON-LD to
    // crawlers with HTTP 200.
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null&review_status=neq.archived`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return (await isGatedEntity(env, 'venue', slug)) ? gatedDetailResult() : null;
  // Same rule as the SPA (fetchVenueWithReviews): a confirmed closure is history, CMS only.
  if (isAdminOnlyClosedVenue(row as { closure_status?: string; closed_at?: string })) return null;
  if (row.safety_gated === true) return gatedDetailResult();

  const name = stringField(row, 'name') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const address = stringField(row, 'address');
  const city = stringField(row, 'city');
  const country = stringField(row, 'country');
  // Same address the SPA prints (src/lib/addressFormat.ts): the structured
  // parts in the country's own order when they exist, else the free text.
  const countryEmbed = row.countries as { code?: unknown } | null | undefined;
  const addressParts: AddressParts = {
    street: stringField(row, 'street'),
    houseNumber: stringField(row, 'house_number'),
    addressExtra: stringField(row, 'address_extra'),
    postalCode: stringField(row, 'postal_code'),
    city,
    state: stringField(row, 'state'),
    countryCode: typeof countryEmbed?.code === 'string' ? countryEmbed.code : undefined,
    address,
  };
  const structuredAddress = hasStructuredAddress(addressParts);
  const addressLine = structuredAddress
    ? [formatAddressInline(addressParts), country].filter(Boolean).join(', ')
    : [address, city, country].filter(Boolean).join(', ');
  const streetAddress = formatStreetLine(addressParts);
  const rawSubtype = stringField(row, 'venue_subtype');
  const rawCategory = stringField(row, 'category');
  // P2.1 — derive a human label that never says "other"; defaults to "space".
  const label = categoryLabel(rawSubtype, rawCategory);
  const labelTitle = categoryLabelTitle(rawSubtype, rawCategory);
  const subtype = rawSubtype ?? rawCategory ?? 'Venue';

  // P2.1+P2.2 — venue title and description templates. Title puts the
  // venue name + city so the click signal stays clear; description leads
  // with a typed clause ("Gay bar in Berlin · …") to lift CTR for
  // category-intent queries. When the row has its own description we use
  // that and only fall back to the template.
  const titledClause = `${labelTitle} in ${city ?? country ?? 'the LGBTQ+ community'}`;
  const meta: RouteMeta = {
    title: truncate(`${name}${city ? ` — ${city}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      description
        ? descriptionSummary(description)
        : `${titledClause} · ${name} on Queer Guide${
            country && country !== city ? `, ${country}` : ''
          }. Hours, location, photos, and recent reviews.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage((arrayField(row, 'images')?.[0] as string) ?? DEFAULT_OG_IMAGE),
  };
  void label;

  // Facts we already hold and were throwing away. `hours` was in the select list
  // and rendered nowhere, while 11,506 of 24,236 live venues (47%) have an empty
  // description — which is why the crawler body for one of those measured 64
  // characters end to end: name, city, nav. These lines are derived from
  // structured columns, never generated prose.
  const factLine = [
    labelTitle,
    city ? `in ${city}` : null,
    country && country !== city ? country : null,
  ]
    .filter(Boolean)
    .join(' ');
  const openingHours = openingHoursSpecification(row.hours);
  const hoursText = formatHoursForCrawler(row.hours) ?? openingHoursText(openingHours);
  const phone = stringField(row, 'phone');
  const website = httpUrl(stringField(row, 'website'));
  const priceRange = priceRangeLabel(numField(row, 'price_range'));
  const firstImage = arrayField(row, 'images')?.[0];
  const image =
    typeof firstImage === 'string' && /^https:\/\//.test(firstImage)
      ? safeOgImage(firstImage)
      : undefined;
  const contactItems = [
    phone
      ? `<li>Phone: <a href="tel:${escape(phone.replace(/[^+\d]/g, ''))}">${escape(phone)}</a></li>`
      : '',
    website
      ? `<li>Website: <a href="${escape(website)}" rel="nofollow noopener">${escape(new URL(website).hostname)}</a></li>`
      : '',
    priceRange ? `<li>Price range: ${escape(priceRange)}</li>` : '',
  ].join('');

  const [glossary, nearby] = await Promise.all([
    getGlossaryVocabulary(env),
    nearbyVenues(env, stringField(row, 'city_id'), slug),
  ]);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${address || city || structuredAddress ? `<p><strong>${escape(addressLine)}</strong></p>` : ''}
      ${factLine ? `<p>${escape(factLine)}${aggregateRatingSentence(row)}</p>` : ''}
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${hoursText ? `<section><h2>Opening hours</h2><p>${escape(hoursText)}</p></section>` : ''}
      ${contactItems ? `<section><h2>Contact</h2><ul>${contactItems}</ul></section>` : ''}
      ${
        nearby.length
          ? `<section><h2>More venues${city ? ` in ${escape(city)}` : ' nearby'}</h2><ul>${nearby
              .map(
                (v) =>
                  `<li><a href="/venues/${encodeURIComponent(v.slug)}">${escape(v.name)}</a>${
                    v.label ? ` · ${escape(v.label)}` : ''
                  }</li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/venues">All venues</a></li>
        ${cityLinkItem(row, city)}
        <li><a href="/events">Events</a></li>
      </ul>
    </nav>
  </main>`;

  // JSON-LD only for a rating that comes with a real review count (TripAdvisor):
  // ratingCount is the number of ratings, not the number of sources, and
  // Foursquare gives no count.
  const taRating = numField(row, 'tripadvisor_rating');
  const taReviews = numField(row, 'tripadvisor_review_count');
  const aggregate =
    taRating !== undefined &&
    taRating >= 1 &&
    taRating <= 5 &&
    taReviews !== undefined &&
    taReviews > 0
      ? { ratingValue: taRating, ratingCount: taReviews }
      : null;

  const localBusiness: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': mapVenueType(subtype),
    name,
    url: `${SITE_ORIGIN}${pathname}`,
    description: descriptionSummary(description) || undefined,
    // P2.3 — only emit PostalAddress when we have a real streetAddress.
    // Schema.org/Google flags PostalAddress entries without streetAddress
    // as invalid LocalBusiness markup. City + country alone go into the
    // areaServed field below; they don't pretend to be a postal address.
    address: streetAddress
      ? {
          '@type': 'PostalAddress',
          streetAddress,
          addressLocality: city,
          addressRegion: stringField(row, 'state'),
          postalCode: stringField(row, 'postal_code'),
          addressCountry: country,
        }
      : undefined,
    areaServed:
      !streetAddress && (city || country) ? [city, country].filter(Boolean).join(', ') : undefined,
    geo:
      numField(row, 'latitude') !== undefined && numField(row, 'longitude') !== undefined
        ? {
            '@type': 'GeoCoordinates',
            latitude: numField(row, 'latitude'),
            longitude: numField(row, 'longitude'),
          }
        : undefined,
    telephone: phone,
    image: image && image !== DEFAULT_OG_IMAGE ? image : undefined,
    priceRange,
    openingHoursSpecification: openingHours,
    sameAs: venueSameAs(row),
    aggregateRating: aggregate
      ? {
          '@type': 'AggregateRating',
          ratingValue: Number(aggregate.ratingValue.toFixed(1)),
          bestRating: 5,
          worstRating: 1,
          ratingCount: aggregate.ratingCount,
        }
      : undefined,
  };

  return {
    meta,
    body,
    jsonLd: renderLd(prune(localBusiness)),
    indexable: row.seo_indexable !== false,
  };
}

/**
 * schema.org `sameAs` for a venue: its website plus its social profiles.
 *
 * Until 2026-10-04 this was `[website]` alone and the select list did not even
 * fetch `social_links`/`instagram`, so a venue's Facebook, Instagram and X
 * profiles never reached the crawler markup — which is the markup crawlers
 * actually see (the client builder in `VenueDetail.meta.ts` only renders when
 * this middleware did not inject). Same normalisation as the client:
 * `socialSameAs` from the shared registry, then the bare `instagram` handle
 * when no Instagram URL is already present.
 */
export function venueSameAs(row: Record<string, unknown>): string[] | undefined {
  const out: string[] = [];
  const website = stringField(row, 'website');
  if (website) out.push(website);
  const links = row.social_links;
  if (links && typeof links === 'object' && !Array.isArray(links)) {
    out.push(...socialSameAs(links as Record<string, unknown>));
  }
  // `instagram` usually holds a full URL rather than a handle (the
  // sync_venue_instagram_from_social trigger copies social_links.instagram
  // verbatim), so it is normalised rather than appended to a profile prefix.
  const ig = normalizeHandle('instagram', stringField(row, 'instagram') ?? '');
  if (ig && !out.some((u) => /instagram\.com/i.test(u))) out.push(buildProfileUrl('instagram', ig));
  const unique = [...new Set(out)];
  return unique.length ? unique : undefined;
}

/** `$`…`$$$$` from venues.price_range (1–4), else undefined. */
function priceRangeLabel(n: number | undefined): string | undefined {
  return n !== undefined && Number.isInteger(n) && n >= 1 && n <= 4 ? '$'.repeat(n) : undefined;
}

/** An absolute http(s) URL, or undefined — never echo a javascript: href. */
function httpUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Up to 8 other indexable venues in the same city — internal links so a crawler
 * reaching one venue reaches its neighbours. Same publishability filter as
 * sitemap-venues.xml, so it never links a page that serves noindex or the gate.
 */
async function nearbyVenues(
  env: Env,
  cityId: string | undefined,
  selfSlug: string,
): Promise<Array<{ slug: string; name: string; label: string | null }>> {
  if (!cityId) return [];
  const rows = await fetchRows(
    env,
    'venues',
    'name,slug,category,venue_subtype',
    `city_id=eq.${encodeURIComponent(cityId)}&slug=neq.${encodeURIComponent(selfSlug)}&slug=not.is.null&seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null&closed_at=is.null&review_status=neq.archived&order=quality_score.desc.nullslast,name.asc`,
    8,
  ).catch(() => []);
  return rows.flatMap((r) => {
    const s = stringField(r, 'slug');
    const n = stringField(r, 'name');
    if (!s || !n) return [];
    return [
      {
        slug: s,
        name: n,
        label: categoryLabelTitle(stringField(r, 'venue_subtype'), stringField(r, 'category')),
      },
    ];
  });
}

function mapVenueType(subtype: string): string {
  const s = subtype.toLowerCase();
  if (s.includes('bar')) return 'BarOrPub';
  if (s.includes('cafe') || s.includes('café')) return 'CafeOrCoffeeShop';
  if (s.includes('club') || s.includes('night')) return 'NightClub';
  if (s.includes('restaurant')) return 'Restaurant';
  if (s.includes('hotel') || s.includes('hostel') || s.includes('accommodation'))
    return 'LodgingBusiness';
  if (s.includes('shop') || s.includes('store') || s.includes('boutique')) return 'Store';
  return 'LocalBusiness';
}

// Events

async function applyPublicEventPlace(env: Env, row: Record<string, unknown>): Promise<void> {
  const eventId = stringField(row, 'id');
  const key = env.SUPABASE_ANON_KEY;
  if (!eventId || !env.SUPABASE_URL || !key) return;
  try {
    const response = await fetch(
      `${trimTrailingSlashes(env.SUPABASE_URL)}/rest/v1/rpc/directory_event_place`,
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_event: eventId }),
      },
    );
    if (!response.ok) return;
    const place: unknown = await response.json();
    if (!place || typeof place !== 'object' || Array.isArray(place)) return;
    const value = place as Record<string, unknown>;
    if (Object.keys(value).some((k) => k !== 'name' && k !== 'address')) return;
    if (![value.name, value.address].every((v) => v === null || typeof v === 'string')) return;
    if (
      !stringField(row, 'venue_name')?.trim() &&
      typeof value.name === 'string' &&
      value.name.trim()
    )
      row.venue_name = value.name;
    if (
      !stringField(row, 'address')?.trim() &&
      typeof value.address === 'string' &&
      value.address.trim()
    )
      row.address = value.address;
  } catch {
    // Fail closed on the supplemental location only; the event remains public.
  }
}

async function eventDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  const rows = await fetchRows(
    env,
    'events',
    'id,parent_event_id,venue_id,title,slug,description,address,city,state,country,postal_code,start_date,end_date,latitude,longitude,images,ticket_url,social_links,organizer_name,venue_name,price_min,price_max,is_free,currency,liveness_status,event_type,timezone,updated_at,safety_gated,status,seo_indexable,date_status,schedule_source:schedule->>source,schedule_kind:schedule->>kind,start_date_precision:field_provenance->start_date->>precision,start_time_status:field_provenance->start_date->>time_status,end_date_precision:field_provenance->end_date->>precision,coordinate_provenance:field_provenance->latitude,cities(slug,seo_indexable,duplicate_of_id,shell_status)',
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null&is_public=eq.true&or=(review_status.is.null,review_status.neq.archived)`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return (await isGatedEntity(env, 'event', slug)) ? gatedDetailResult() : null;
  if (row.safety_gated === true) return gatedDetailResult();

  // This existing public RPC can return only an event-scoped name/address,
  // after checking approved public event/venue, private/safety and evidence
  // rules. Keep event-owned text when present; never load hidden venue fields.
  const liveDirectoryPlace =
    !!stringField(row, 'venue_id') &&
    (!stringField(row, 'venue_name')?.trim() || !stringField(row, 'address')?.trim());
  if (liveDirectoryPlace) await applyPublicEventPlace(env, row);

  const title = stringField(row, 'title') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const city = stringField(row, 'city');
  const country = stringField(row, 'country');
  const state = {
    status: stringField(row, 'status'),
    liveness_status: stringField(row, 'liveness_status'),
  };
  const statusLabel = eventStateLabel(state);
  const indexedSchedule = isAgendaqIndexedSchedule(row);
  const timePending =
    !indexedSchedule && row.start_date_precision === 'day' && row.start_time_status === 'pending';
  const startDate = indexedSchedule ? undefined : eventDateField(row, 'start_date');
  const endDate = indexedSchedule ? undefined : eventDateField(row, 'end_date');
  const bounds = eventDateBounds(row);
  const startCalendarDate = eventBoundCalendarDay(bounds, 'start_date') || undefined;
  const endCalendarDate = eventBoundCalendarDay(bounds, 'end_date') || undefined;
  // A projected date is a listing site's guess, not the organiser's: publish the month only.
  const expectedMonth =
    startDate && row.date_status === 'projected'
      ? new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(startDate),
        )
      : null;

  const meta: RouteMeta = {
    title: truncate(`${title}${city ? ` in ${city}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      descriptionSummary(description) ||
        `${title} — LGBTQ+ event${city ? ` in ${city}` : ''}${
          expectedMonth
            ? `, expected ${expectedMonth}`
            : startDate
              ? ` on ${startCalendarDate}`
              : ''
        } on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage((arrayField(row, 'images')?.[0] as string) ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      ${statusLabel ? `<p>${escape(statusLabel)}</p>` : ''}
      ${indexedSchedule ? '<p><strong>When:</strong> Multiple scheduled dates. See the event schedule for individual sessions.</p>' : expectedMonth ? `<p><strong>When:</strong> Expected ${escape(expectedMonth)} (date not yet confirmed)</p>` : startDate ? `<p><strong>When:</strong> <time datetime="${escape(startDate)}">${escape(startCalendarDate ?? startDate)}</time>${endDate ? ` – <time datetime="${escape(endDate)}">${escape(endCalendarDate ?? endDate)}</time>` : ''}</p>` : ''}
      ${timePending ? `<p>${row.status === 'completed' ? 'Start time unknown' : 'Time to be announced'}.</p>` : ''}
      ${city ? `<p><strong>Where:</strong> ${escape([stringField(row, 'venue_name'), stringField(row, 'address'), city, country].filter(Boolean).join(', '))}</p>` : ''}
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/events">All events</a></li>
        ${cityLinkItem(row, city)}
        <li><a href="/venues">Venues</a></li>
      </ul>
    </nav>
  </main>`;

  const eventLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: title,
    description: descriptionSummary(description) || undefined,
    startDate,
    endDate,
    eventStatus: eventStatusLd(eventState(state)),
    eventAttendanceMode:
      stringField(row, 'liveness_status') === 'moved_online'
        ? 'https://schema.org/OnlineEventAttendanceMode'
        : 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: stringField(row, 'venue_name') ?? city ?? 'Unknown',
      address: {
        '@type': 'PostalAddress',
        streetAddress: stringField(row, 'address'),
        addressLocality: city,
        addressRegion: stringField(row, 'state'),
        postalCode: stringField(row, 'postal_code'),
        addressCountry: country,
      },
      // The city's midpoint is not where the event is; the address stands alone.
      geo:
        numField(row, 'latitude') !== undefined &&
        numField(row, 'longitude') !== undefined &&
        !isCityCentroid({
          latitude: numField(row, 'latitude'),
          field_provenance: { latitude: row.coordinate_provenance },
        })
          ? {
              '@type': 'GeoCoordinates',
              latitude: numField(row, 'latitude'),
              longitude: numField(row, 'longitude'),
            }
          : undefined,
    },
    image: arrayField(row, 'images')?.[0],
    url: `${SITE_ORIGIN}${pathname}`,
    organizer: stringField(row, 'organizer_name')
      ? { '@type': 'Organization', name: stringField(row, 'organizer_name') }
      : undefined,
    // The SPA's Event block (src/pages/EventDetail.tsx) publishes these; this one
    // is canonical (useMeta skips the SPA copy), so it must carry them too.
    sameAs: socialSameAs(row.social_links as Record<string, unknown> | null),
    offers:
      eventDateAvailable(state) &&
      (stringField(row, 'ticket_url') ||
        numField(row, 'price_min') !== undefined ||
        row.is_free === true)
        ? eventOfferLd(row)
        : undefined,
  };

  // A festival and its day-parts published four competing indexable Event
  // documents with nothing declaring the relation, so a crawler had no way to
  // tell an umbrella from its own programme. schema.org has had subEvent and
  // superEvent all along and the data has existed since parent_event_id shipped.
  //
  // Exactly ONE extra query, on an indexed column (events_parent_event_id_idx),
  // and only the arm this row needs: a child already knows its parent id from
  // its own row, an umbrella has to look its children up. `p_limit` is capped
  // because subEvent is a hint for a crawler, not a sitemap — the day-part pages
  // are in sitemap-events.xml on their own account.
  if (!indexedSchedule) await attachProgrammeLd(env, row, eventLd);

  // seo_indexable was in neither the select nor this return, so an event page
  // was indexable whatever the column said. The stale comment further down this
  // file claiming eventDetail "already" honoured it was simply wrong.
  // Neither a projected date nor a schedule container is an exact, separately
  // addressable event; its source span must not be indexed as one continuous Event.
  return {
    meta,
    body,
    jsonLd: expectedMonth || indexedSchedule ? '' : renderLd(prune(eventLd)),
    indexable: row.seo_indexable !== false,
    liveDirectoryPlace,
  };
}

/**
 * The event Offer. priceCurrency was a literal 'EUR' on every event, so a
 * US$25 ticket was published as €25. The row's own `currency` (derived from the
 * country by trg_events_set_currency) is used; with no currency the price is
 * dropped rather than guessed, because Google rejects a price without one.
 */
export function eventOfferLd(row: Record<string, unknown>): Record<string, unknown> {
  const currency = stringField(row, 'currency')?.toUpperCase();
  const price = row.is_free === true ? 0 : numField(row, 'price_min');
  const soldOut = stringField(row, 'liveness_status') === 'sold_out';
  return {
    '@type': 'Offer',
    url: stringField(row, 'ticket_url'),
    price: currency ? price : undefined,
    priceCurrency: currency && price !== undefined ? currency : undefined,
    // A reachable event page (liveness "live"), a price, or a ticket URL
    // does not establish ticket inventory. Only publish the explicit negative
    // signal; omit availability when stock is unknown.
    availability: soldOut ? 'https://schema.org/SoldOut' : undefined,
  };
}

/**
 * Declare the programme relation on an event's JSON-LD.
 *
 * Mirrors `programmeLd()` in `src/lib/eventProgrammeLd.ts`, which the SPA uses —
 * `functions/` and `src/` do not share a module graph, so the two are kept in step
 * by `src/lib/__tests__/eventProgrammeLd.test.ts` rather than by an import.
 */
async function attachProgrammeLd(
  env: Env,
  row: Record<string, unknown>,
  eventLd: Record<string, unknown>,
): Promise<void> {
  const parentId = stringField(row, 'parent_event_id');
  const selfId = stringField(row, 'id');

  if (parentId) {
    const parents = await fetchRows(
      env,
      'events',
      'title,slug',
      `id=eq.${encodeURIComponent(parentId)}&duplicate_of_id=is.null&status=not.in.(cancelled,unconfirmed)&safety_gated=is.false&or=(review_status.is.null,review_status.neq.archived)`,
      1,
    );
    const parent = parents[0];
    if (parent) {
      eventLd.superEvent = {
        '@type': 'Event',
        name: stringField(parent, 'title'),
        url: `${SITE_ORIGIN}/events/${stringField(parent, 'slug')}`,
      };
    }
    return;
  }

  if (!selfId) return;

  // safety_gated=is.false is not decoration: a gated child must not be named in a
  // public document. gatedDetailResult() already withholds the child's own page,
  // and listing its title and url here would hand a crawler exactly what that gate
  // exists to withhold.
  const children = await fetchRows(
    env,
    'events',
    'title,slug,start_date,end_date,date_status,start_date_precision:field_provenance->start_date->>precision,start_time_status:field_provenance->start_date->>time_status,end_date_precision:field_provenance->end_date->>precision',
    `parent_event_id=eq.${encodeURIComponent(selfId)}&duplicate_of_id=is.null&status=not.in.(cancelled,unconfirmed)&safety_gated=is.false&or=(review_status.is.null,review_status.neq.archived)&order=start_date.asc`,
    25,
  );
  if (children.length === 0) return;

  eventLd.subEvent = children.map((c) => ({
    '@type': 'Event',
    name: stringField(c, 'title'),
    url: `${SITE_ORIGIN}/events/${stringField(c, 'slug')}`,
    startDate:
      c.date_status === 'projected'
        ? undefined
        : eventBoundIsDateOnly(eventDateBounds(c), 'start_date')
          ? stringField(c, 'start_date')?.slice(0, 10)
          : eventDateField(c, 'start_date'),
  }));
}

// News articles

async function newsDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  const rows = await fetchRows(
    env,
    'news_articles',
    'title,slug,excerpt,content,content_language,author,image_url,published_at,url,publisher_name,updated_at,seo_indexable,media_type,audio_url,duration_seconds,source_id',
    // archived_at — fetchRows reads with the service role, so the RLS policy
    // that hides archived articles from every other reader does not apply here
    // and the filter has to be repeated.
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null&archived_at=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const title = stringField(row, 'title') ?? slug;
  // P2.4 — excerpt occasionally contains inline HTML (anchors, em). The
  // meta description tag must be plain text or social previews render
  // raw tags. Strip + collapse whitespace before truncating.
  const excerpt = cleanExcerpt(stringField(row, 'excerpt') ?? '');
  const content = stringField(row, 'content');
  const bodyExcerpt = content
    ? boundArticleBody(cleanContent(content, stringField(row, 'excerpt') ?? '', title)).text
    : excerpt;
  const publishedAt = stringField(row, 'published_at');
  // Same cleaning as the SPA byline and its NewsArticle block (src/pages/NewsDetail.tsx).
  const author = cleanAuthor(stringField(row, 'author') ?? '') || undefined;
  const publisher = stringField(row, 'publisher_name');
  const image = stringField(row, 'image_url');

  const meta: RouteMeta = {
    title: truncate(`${title}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(excerpt || `${title} — LGBTQ+ news on Queer Guide.`, MAX_DESC),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  // url is the item's key, not always a page (an MP3 or a feed GUID for many
  // podcast episodes): link it only when it is one.
  let sourceLink = newsOriginalPage(stringField(row, 'url'), null);
  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      <p>${author ? `<em>By ${escape(author)}</em>` : ''}${author && publisher ? ' · ' : ''}${publisher ? `Published on ${escape(publisher)}` : ''}</p>
      ${publishedAt && Number.isFinite(Date.parse(publishedAt)) ? `<p>Published <time datetime="${escape(publishedAt)}">${escape(publishedAt.slice(0, 10))}</time></p>` : ''}
      ${bodyExcerpt ? `<h2>Excerpt${publisher ? ` from ${escape(publisher)}` : ''}</h2>${paragraphsHtmlLinked(bodyExcerpt, glossary)}` : ''}
      ${sourceLink ? `<p><a href="${escape(sourceLink)}" rel="nofollow noopener">Read the full article at ${escape(publisher ?? 'the source')}</a></p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/news">All news</a></li>
        <li><a href="/blog">Long-form essays</a></li>
        <li><a href="/tags">Glossary</a></li>
      </ul>
    </nav>
  </main>`;

  const articleLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title,
    inLanguage: stringField(row, 'content_language') ?? undefined,
    description: excerpt || undefined,
    datePublished: stringField(row, 'published_at'),
    dateModified: stringField(row, 'updated_at') ?? stringField(row, 'published_at'),
    author: author ? { '@type': 'Person', name: author } : undefined,
    // `publisher` is the organization publishing THIS page, which is Queer
    // Guide — so it takes Queer Guide's name and Queer Guide's logo.
    //
    // Until 2026-09-10 this emitted `news_articles.publisher_name` (the
    // ORIGINATING outlet) paired with Queer Guide's own icon as that outlet's
    // logo, e.g. `{"name":"Variety","logo":{"url":".../icons/icon-192.png"}}`
    // — a false claim about a third party, served on up to 24,117 URLs, in the
    // one property Google reads as a NewsArticle trust signal. The column is
    // also not always an organization at all: the top values include
    // "Google News LGBT Rights", "NewsData.io" and "Reddit LGBT", which are
    // feeds, so no logo could ever have been correct for them.
    //
    // The originating outlet is still credited, in the property that actually
    // means it. `sourceOrganization` carries no logo because we do not hold
    // theirs — omitting it is honest, inventing one is how this started.
    publisher: {
      '@type': 'Organization',
      name: 'Queer Guide',
      url: SITE_ORIGIN,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_ORIGIN}/icons/icon-192.png`,
      },
    },
    sourceOrganization: publisher ? { '@type': 'Organization', name: publisher } : undefined,
    image: image ? [image] : undefined,
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${SITE_ORIGIN}${pathname}` },
    url: `${SITE_ORIGIN}${pathname}`,
    isBasedOn: sourceLink,
  };

  // A PODCAST EPISODE IS NOT A NEWS ARTICLE.
  //
  // Until now every one of the 8,000+ episode URLs was served to crawlers as a
  // NewsArticle with no audio anywhere in the document and a "Read the full
  // article at <publisher>" call to action pointing at a show's homepage. The
  // type was wrong and the one property that matters — where the audio is —
  // was absent, so nothing could ever surface these as listenable results.
  //
  // The page KEEPS its /news/:slug URL. There is no /podcasts/:show/:episode:
  // those URLs are already indexed, and a second space would only fight them.
  const audioUrl = stringField(row, 'audio_url');
  if (stringField(row, 'media_type') === 'podcast') {
    // One extra round trip, taken only on this branch, so the episode can name
    // the series it belongs to and link the show page.
    let showName: string | null = null;
    let showSlug: string | null = null;
    const sourceId = stringField(row, 'source_id');
    if (sourceId) {
      const shows = await fetchRows(
        env,
        'news_sources',
        'name,slug,website_url',
        `id=eq.${encodeURIComponent(sourceId)}`,
        1,
      );
      showName = stringField(shows[0] ?? {}, 'name') ?? null;
      showSlug = stringField(shows[0] ?? {}, 'slug') ?? null;
      sourceLink = newsOriginalPage(
        stringField(row, 'url'),
        stringField(shows[0] ?? {}, 'website_url'),
      );
    }
    const dur = isoDuration(row.duration_seconds as number | null | undefined);

    const episodeBody = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      <p>${showName ? `<em>From ${escape(showName)}</em>` : ''}</p>
      ${excerpt ? paragraphsHtmlLinked(excerpt, glossary) : ''}
      ${audioUrl ? `<p><a href="${escape(audioUrl)}" rel="nofollow noopener">Listen to this episode</a></p>` : `<p>Audio unavailable here.</p>${sourceLink ? `<p><a href="${escape(sourceLink)}" rel="nofollow noopener">View episode at publisher</a></p>` : ''}`}
      ${showSlug ? `<p><a href="/podcasts/${escape(showSlug)}">All episodes of ${escape(showName ?? 'this show')}</a></p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/podcasts">All podcasts</a></li>
        <li><a href="/news">All news</a></li>
        <li><a href="/tags">Glossary</a></li>
      </ul>
    </nav>
  </main>`;

    const episodeLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'PodcastEpisode',
      name: title,
      description: excerpt || undefined,
      datePublished: stringField(row, 'published_at'),
      image: image || undefined,
      url: `${SITE_ORIGIN}${pathname}`,
      associatedMedia: audioUrl
        ? {
            '@type': 'AudioObject',
            contentUrl: audioUrl,
            encodingFormat: 'audio/mpeg',
            duration: dur,
          }
        : undefined,
      timeRequired: dur,
      partOfSeries: showName
        ? {
            '@type': 'PodcastSeries',
            name: showName,
            url: showSlug ? `${SITE_ORIGIN}/podcasts/${showSlug}` : undefined,
          }
        : undefined,
    };

    return {
      meta,
      body: episodeBody,
      jsonLd: renderLd(prune(episodeLd)),
      indexable: row.seo_indexable !== false,
    };
  }

  // News detail pages are first-class again (the P1.2 410 Gone handler was
  // removed). Index per the row's own quality gate — seo_indexable is set
  // false on low-quality / unverified articles, so respect it.
  return {
    meta,
    body,
    jsonLd: renderLd(prune(articleLd)),
    indexable: row.seo_indexable !== false,
    ogType: 'article',
  };
}

/** Seconds -> ISO-8601 duration. schema.org wants `PT1H2M30S`, not `3750`. */
function isoDuration(seconds: number | null | undefined): string | undefined {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const total = Math.round(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${sec || (!h && !m) ? `${sec}S` : ''}`;
}

/**
 * /podcasts/:slug — a show.
 *
 * The show entity is a news_sources row; there is no podcasts table. The body
 * lists recent episodes as links to their /news/:slug pages, which is the
 * hub -> detail edge that makes 8,000 episode URLs reachable by a crawler that
 * does not run JavaScript.
 */
async function podcastShowDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'news_sources',
    'id,name,slug,description,url,website_url,artwork_url,episode_count',
    // is_active repeated here because fetchRows reads with the service role and
    // the RLS policy that hides inactive sources does not apply to it.
    `slug=eq.${encodeURIComponent(slug)}&feed_type=eq.podcast&is_active=eq.true`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const name = stringField(row, 'name') ?? slug;
  const description = collapseWs(stripHtml(stringField(row, 'description') ?? ''));
  const artwork = stringField(row, 'artwork_url');
  const website = stringField(row, 'website_url');
  const feed = stringField(row, 'url');
  const id = stringField(row, 'id');

  const episodes = id
    ? await fetchRows(
        env,
        'news_articles',
        'title,slug,published_at',
        `source_id=eq.${encodeURIComponent(id)}&media_type=eq.podcast&duplicate_of_id=is.null&archived_at=is.null&order=published_at.desc`,
        50,
      )
    : [];

  const meta: RouteMeta = {
    title: truncate(`${name} — Podcast${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(description || `${name} — an LGBTQ+ podcast on Queer Guide.`, MAX_DESC),
    ogImage: safeOgImage(artwork ?? DEFAULT_OG_IMAGE),
  };

  const items = episodes
    .filter((e) => typeof e.slug === 'string' && e.slug)
    .map(
      (e) =>
        `<li><a href="/news/${escape(String(e.slug))}">${escape(String(e.title ?? e.slug))}</a></li>`,
    )
    .join('');

  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${description ? `<p>${escape(description)}</p>` : ''}
      ${website ? `<p><a href="${escape(website)}" rel="nofollow noopener">${escape(name)} website</a></p>` : ''}
      ${items ? `<h2>Episodes</h2><ul>${items}</ul>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/podcasts">All podcasts</a></li>
        <li><a href="/news">LGBTQ+ news</a></li>
      </ul>
    </nav>
  </main>`;

  const seriesLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'PodcastSeries',
    name,
    description: description || undefined,
    url: `${SITE_ORIGIN}${pathname}`,
    image: artwork || undefined,
    webFeed: feed || undefined,
    sameAs: website || undefined,
  };

  return {
    meta,
    body,
    jsonLd: renderLd(prune(seriesLd)),
    // A show with no episodes is a thin page. The same gate is applied by the
    // hub query and by sitemap-podcasts.xml, and the three must agree.
    indexable: Number(row.episode_count ?? 0) > 0,
  };
}

// Personalities

async function personalityDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  //
  // visibility=eq.public is load-bearing. fetchRows PREFERS the service-role
  // key, so it bypasses RLS: without this filter a draft personality is served
  // to crawlers as a fully prerendered page — title, description, bio, image —
  // even though the SPA renders "Personality not found" for the same URL.
  //
  // That is how Googlebot was still receiving
  // "<title>Carl Sagan — Adult performer</title>" after the 2026-08 namesake
  // repair had already unpublished the row. The exposed set was precisely the
  // rows pulled from public view *because* their identity data was wrong or
  // unverified.
  const rows = await fetchRows(
    env,
    'personality_public_profiles',
    'name,slug,bio,description,image_url,resolved_image_url,profession,lgbti_connection,lgbti_details,birth_date,death_date,birth_place,nationality,pronouns,website_url,updated_at,is_living,seo_indexable,canonical_tags',
    `slug=eq.${encodeURIComponent(slug)}`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  // The read model has no website_status, so ask the table only when there is
  // a website to drop: personality-link-checker marks dead links there, and
  // the page hides the button for them (PersonalityDetail.parts.tsx).
  let website = stringField(row, 'website_url');
  if (website) {
    const status = await fetchRows(
      env,
      'personalities',
      'website_status',
      `slug=eq.${encodeURIComponent(slug)}`,
      1,
    ).catch(() => []);
    if (stringField(status[0] ?? {}, 'website_status') === 'dead_link') website = undefined;
  }

  const name = stringField(row, 'name') ?? slug;
  const bio = stringField(row, 'bio') ?? '';
  const description = stringField(row, 'description') ?? '';
  const profession = stringField(row, 'profession');
  const image = stringField(row, 'resolved_image_url') ?? stringField(row, 'image_url');
  const birthDate = stringField(row, 'birth_date');
  const deathDate = stringField(row, 'death_date');

  const meta: RouteMeta = {
    title: truncate(`${name}${profession ? ` — ${profession}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      descriptionSummary(description) ||
        descriptionSummary(bio) ||
        `${name} — notable LGBTQ+ figure on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const tagSlugs = new Set(arrayField(row, 'canonical_tags') ?? []);
  const topics = [
    ...new Map(
      glossary.filter((term) => tagSlugs.has(term.slug)).map((term) => [term.slug, term]),
    ).values(),
  ];
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${profession ? `<p><strong>${escape(profession)}</strong></p>` : ''}
      ${birthDate || deathDate ? `<p>${birthDate ? escape(birthDate.slice(0, 10)) : '?'} – ${deathDate ? escape(deathDate.slice(0, 10)) : row.is_living === true ? 'present' : '?'}</p>` : ''}
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${bio && bio !== description ? paragraphsHtmlLinked(bio, glossary) : ''}
      ${topics.length ? `<section><h2>Related topics</h2><ul>${topics.map((term) => `<li><a href="${escape(glossaryHref(term.slug))}">${escape(term.surfaceForm)}</a></li>`).join('')}</ul></section>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/personalities">All personalities</a></li>
        <li><a href="/tags">Glossary</a></li>
      </ul>
    </nav>
  </main>`;

  const personLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    description: descriptionSummary(description) || descriptionSummary(bio) || undefined,
    jobTitle: profession,
    image,
    birthDate,
    deathDate,
    birthPlace: stringField(row, 'birth_place')
      ? { '@type': 'Place', name: stringField(row, 'birth_place') }
      : undefined,
    nationality: stringField(row, 'nationality'),
    sameAs: website ? [website] : undefined,
    url: `${SITE_ORIGIN}${pathname}`,
  };

  // Honour the row's own indexability gate, the way newsDetail (`indexable:
  // row.seo_indexable !== false`) does. Omitting it made `detail.indexable !==
  // false` in _middleware trivially true, so a personality page was ALWAYS
  // indexable — `seo_indexable=false`, which the thin-content trigger sets, had
  // no effect on this route at all.
  //
  // This comment also named eventDetail as already doing it. That was false
  // when written and stayed false until 2026-08-29 — eventDetail had
  // seo_indexable in neither its select nor its return. Both it and cityDetail
  // carry the gate now.
  return {
    meta,
    body,
    jsonLd: renderLd(prune(personLd)),
    indexable: row.seo_indexable !== false,
    ogType: 'profile',
  };
}

/**
 * "Portland, Maine" when the city has a same-name sibling in its country,
 * otherwise just "Portland". Prefers the region's name; falls back to the
 * ISO 3166-2 suffix ("US-ME" -> "ME") when region_name is empty or numeric.
 */
export function cityTitleLabel(
  name: string,
  regionName: string | undefined | null,
  regionCode: string | undefined | null,
  hasSameNameSibling: boolean,
): string {
  if (!hasSameNameSibling) return name;
  const rn = regionName?.trim();
  if (rn && !/^[0-9]+$/.test(rn) && rn.toLowerCase() !== name.toLowerCase())
    return `${name}, ${rn}`;
  const m = /^[A-Z]{2}-([A-Z0-9]{1,3})$/.exec(regionCode?.trim() ?? '');
  if (m && !/^[0-9]+$/.test(m[1])) return `${name}, ${m[1]}`;
  return name;
}

// City — programmatic SEO surface for /city/:slug

async function cityDetail(
  env: Env,
  slug: string,
  pathname: string,
  locale?: string | null,
): Promise<DetailResult | null> {
  // shell_status + seo_indexable were absent from this select entirely, so the
  // crawler response was unconditionally indexable regardless of what either
  // column said — the same hole villageDetail and personalityDetail had. This
  // ran with the service role, so RLS could never have covered it.
  const cityRow = await fetchOne(
    env,
    'cities',
    'slug',
    slug,
    'id,name,slug,description,description_i18n,editorial_hook,description_sources:field_provenance->description->source_urls,image_url,curated_image_url,image_flagged,latitude,longitude,country_id,is_capital,is_major_city,population,lgbt_friendly_rating,shell_status,seo_indexable,updated_at,region_name,region_code',
  );
  if (!cityRow) return null;

  // 'ghost' is the archived disposition archive_city_as_nonplace writes for a
  // row that is not a place at all — a Bundesland, a continent, a country in
  // German. Returning null makes the middleware serve a hard 404, which matches
  // what the SPA now does, rather than publishing "LGBTQ+ guide to Hessen" with
  // a mere noindex.
  //
  // 'merged' returns null for the same reason but reaches a different answer:
  // the middleware tries resolveSlugRedirect first and emits a 301, because a
  // redirect is better than a 404 when a canonical row exists.
  //
  // THIS BRANCH USED TO TEST 'ghost' ALONE and the comment already claimed
  // 'merged' was "left to resolveSlugRedirect" — which was false, because
  // SLUG_REDIRECT_KINDS had no city entry and `city_slug_redirects` did not
  // exist. So a merged city was fetched and rendered like any other: measured
  // on prod, /city/antwerpen served HTTP 200 with a self-canonical while
  // /city/antwerp held the content. Both halves are now real.
  const shell = stringField(cityRow, 'shell_status');
  if (shell === 'ghost' || shell === 'merged') return null;

  const name = stringField(cityRow, 'name') ?? slug;
  const cityTranslation = descriptionTranslation(cityRow, locale);
  const description = cityTranslation.text ?? stringField(cityRow, 'description') ?? '';
  const image = stringField(cityRow, 'image_url');
  const cityId = stringField(cityRow, 'id');

  // Since 99991791233840 one country may hold two cities of the same name
  // (Portland, Maine and Portland, Oregon). Their pages must not share a
  // title, so the region is added exactly when a live same-name sibling
  // exists — never otherwise, so the other ~5,600 titles do not move.
  const countryId = stringField(cityRow, 'country_id');
  const siblings =
    cityId && countryId
      ? await fetchRows(
          env,
          'cities',
          'id',
          `country_id=eq.${countryId}&name=eq.${encodeURIComponent(name)}&duplicate_of_id=is.null&id=neq.${cityId}`,
          1,
        ).catch(() => [])
      : [];
  const label = cityTitleLabel(
    name,
    stringField(cityRow, 'region_name'),
    stringField(cityRow, 'region_code'),
    siblings.length > 0,
  );

  // Aggregate venues + events for this city. Best-effort — if either fails the
  // page still renders with whatever we have.
  // News mirrors what CityDetail shows humans (useNewsArticles: city_ids AND
  // country_ids overlap, newest 5), so the bot links are a subset of the page.
  const [venues, events, news, districts, countries, peerCities] = await Promise.all([
    cityId
      ? fetchRows(
          env,
          'venues',
          'name,slug,address,category,venue_subtype,foursquare_rating',
          // Safety layer — never list high-risk-country venues in the
          // prerendered city page (service-role fetch bypasses RLS).
          `city_id=eq.${cityId}&slug=not.is.null&seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null&review_status=neq.archived&closed_at=is.null&order=foursquare_rating.desc.nullslast,slug.asc`,
          24,
        ).catch(() => [])
      : Promise.resolve([]),
    cityId
      ? fetchRows(
          env,
          'events',
          'title,slug,start_date,date_status',
          `city_id=eq.${cityId}&slug=not.is.null&seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null&status=not.in.(cancelled,unconfirmed)&start_date=gte.${new Date().toISOString().slice(0, 10)}&order=start_date.asc,slug.asc`,
          10,
        ).catch(() => [])
      : Promise.resolve([]),
    cityId
      ? fetchRows(
          env,
          'news_articles',
          'title,slug,published_at',
          [
            `city_ids=ov.{${cityId}}`,
            countryId ? `country_ids=ov.{${countryId}}` : '',
            'slug=not.is.null',
            'seo_indexable=eq.true',
            'published_at=not.is.null',
            'content=not.is.null',
            'content=neq.',
            'archived_at=is.null',
            'duplicate_of_id=is.null',
            'or=(quality_status.eq.passed,and(quality_status.is.null,or(quality_score.is.null,quality_score.gte.50)))',
            'order=published_at.desc,slug.asc',
          ]
            .filter(Boolean)
            .join('&'),
          5,
        ).catch(() => [])
      : Promise.resolve([]),
    cityId
      ? fetchRows(
          env,
          'queer_villages',
          'name,slug',
          `city_id=eq.${cityId}&slug=not.is.null&seo_indexable=eq.true&duplicate_of_id=is.null&shell_status=not.in.(ghost,merged)`,
          12,
          'name.asc,slug.asc',
        ).catch(() => [])
      : Promise.resolve([]),
    countryId
      ? fetchRows(
          env,
          'countries',
          'name,slug',
          `id=eq.${countryId}&slug=not.is.null&seo_indexable=eq.true&duplicate_of_id=is.null&shell_status=not.in.(ghost,merged)`,
          1,
        ).catch(() => [])
      : Promise.resolve([]),
    cityId && countryId
      ? fetchRows(
          env,
          'cities',
          'name,slug',
          `country_id=eq.${countryId}&id=neq.${cityId}&seo_indexable=eq.true&duplicate_of_id=is.null&shell_status=not.in.(ghost,merged)&slug=not.is.null&slug=not.like.tmp-%&population=gte.50000`,
          3,
          'population.desc,slug.asc',
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  const editorialSummary = stringField(cityRow, 'editorial_hook');
  const meta: RouteMeta = {
    title: truncate(`LGBTQ+ guide to ${label}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      (!cityTranslation.text && editorialSummary && editorialSummary.length >= 80
        ? editorialSummary
        : descriptionSummary(description)) ||
        `Queer venues, events, hotels and travel tips for ${label}. ${venues.length} venues, ${events.length} upcoming events on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const venuesList = venues
    .filter((v) => stringField(v, 'slug'))
    .map((v) => {
      const vname = escape(stringField(v, 'name') ?? '');
      const vslug = escape(stringField(v, 'slug') ?? '');
      const vsub = stringField(v, 'venue_subtype') ?? stringField(v, 'category');
      return `<li><a href="/venues/${vslug}">${vname}</a>${vsub ? ` — ${escape(vsub)}` : ''}</li>`;
    })
    .join('\n        ');

  const eventsList = events
    .filter((e) => stringField(e, 'slug'))
    .map((e) => {
      const ename = escape(stringField(e, 'title') ?? '');
      const eslug = escape(stringField(e, 'slug') ?? '');
      const edate = stringField(e, 'start_date');
      const date =
        e.date_status === 'projected'
          ? ` — ${escape(expectedMonthLabel(e))}`
          : edate
            ? ` — <time datetime="${escape(edate)}">${escape(edate.slice(0, 10))}</time>`
            : '';
      return `<li><a href="/events/${eslug}">${ename}</a>${date}</li>`;
    })
    .join('\n        ');

  const newsList = news
    .filter((n) => stringField(n, 'slug'))
    .map((n) => {
      const ntitle = escape(stringField(n, 'title') ?? '');
      const nslug = escape(stringField(n, 'slug') ?? '');
      const ndate = stringField(n, 'published_at');
      return `<li><a href="/news/${nslug}">${ntitle}</a>${ndate ? ` — <time datetime="${escape(ndate)}">${escape(ndate.slice(0, 10))}</time>` : ''}</li>`;
    })
    .join('\n        ');

  const glossary = await getGlossaryVocabulary(env);
  const districtsList = districts
    .filter((d) => stringField(d, 'slug'))
    .map(
      (d) =>
        `<li><a href="/villages/${encodeURIComponent(String(d.slug))}">${escape(String(d.name ?? d.slug))}</a></li>`,
    )
    .join('\n');
  const country = countries[0];
  // Same-country subset of the visible SimilarCities recommendations.
  const peerLinks = peerCities
    .filter((city) => stringField(city, 'slug'))
    .map(
      (city) =>
        `<li><a href="/city/${encodeURIComponent(String(city.slug))}">${escape(String(city.name ?? city.slug))}</a></li>`,
    )
    .join('\n');
  const sourceLinks = (arrayField(cityRow, 'description_sources') ?? [])
    .filter(
      (url): url is string =>
        typeof url === 'string' && url.startsWith('https://') && URL.canParse(url),
    )
    .slice(0, 4)
    .map(
      (url) =>
        `<a href="${escape(url)}" rel="noopener noreferrer">${escape(new URL(url).hostname)}</a>`,
    )
    .join(' · ');
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>LGBTQ+ guide to ${escape(label)}</h1>
      ${description ? paragraphsHtmlLinked(description, glossary) : `<p>${escape(name)} is part of the global queer life Queer Guide tracks. Below are the venues, events and travel tips we have on file for ${escape(name)}.</p>`}
      ${!cityTranslation.text && sourceLinks ? `<p>Introduction sources: ${sourceLinks}</p>` : ''}
      ${districtsList ? `<section><h2>Queer districts in ${escape(label)}</h2><ul>${districtsList}</ul></section>` : ''}
      ${venues.length ? `<section><h2>Top LGBTQ+ venues in ${escape(label)}</h2><ul>\n        ${venuesList}\n      </ul></section>` : ''}
      ${events.length ? `<section><h2>Upcoming LGBTQ+ events in ${escape(label)}</h2><ul>\n        ${eventsList}\n      </ul></section>` : ''}
      ${newsList ? `<section><h2>LGBTQ+ news from ${escape(label)}</h2><ul>\n        ${newsList}\n      </ul></section>` : ''}
      ${country && peerLinks ? `<section><h2>More LGBTQ+ destinations in ${escape(String(country.name))}</h2><ul>${peerLinks}</ul></section>` : ''}
      <section><h2>Plan your trip</h2><p>Check the ${country ? `<a href="/country/${encodeURIComponent(String(country.slug))}">country guide</a>` : '<a href="/travel">travel guide</a>'} before you go. Browse <a href="/hotels">hotel listings</a> and <a href="/travel">more destinations</a> to plan your trip.</p></section>
    </article>
    <nav aria-label="Site sections">
      <ul>
        ${country ? `<li><a href="/country/${encodeURIComponent(String(country.slug))}">${escape(String(country.name))}: country guide</a></li>` : ''}
        <li><a href="/cities">All cities</a></li>
        <li><a href="/venues">All venues</a></li>
        <li><a href="/events">All events</a></li>
        <li><a href="/travel">Travel</a></li>
      </ul>
    </nav>
  </main>`;

  const placeLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Place',
    name,
    description: descriptionSummary(description) || `LGBTQ+ guide to ${label} on Queer Guide.`,
    url: `${SITE_ORIGIN}${pathname}`,
    image,
    geo:
      numField(cityRow, 'latitude') !== undefined && numField(cityRow, 'longitude') !== undefined
        ? {
            '@type': 'GeoCoordinates',
            latitude: numField(cityRow, 'latitude'),
            longitude: numField(cityRow, 'longitude'),
          }
        : undefined,
  };

  const itemList: Record<string, unknown> | null = venues.length
    ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: `LGBTQ+ venues in ${name}`,
        itemListElement: venues
          .filter((v) => stringField(v, 'slug'))
          .map((v, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${SITE_ORIGIN}/venues/${stringField(v, 'slug')}`,
            name: stringField(v, 'name'),
          })),
      }
    : null;

  const jsonLd = renderLd(prune(placeLd)) + (itemList ? '\n' + renderLd(prune(itemList)) : '');

  const heroPreload = destinationHeroPreload(cityOrCountryHeroUrl('city', cityRow));
  return {
    meta,
    body,
    jsonLd,
    indexable: cityRow.seo_indexable !== false,
    preloads: heroPreload ? [heroPreload] : undefined,
    translatedLocales: cityTranslation.locales,
  };
}

// Country — /country/:slug

async function countryDetail(
  env: Env,
  slug: string,
  pathname: string,
  locale?: string | null,
): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  const rows = await fetchRows(
    env,
    'countries',
    'id,name,slug,code,description,description_i18n,editorial_hook,editorial_long,image_url,curated_image_url,image_flagged,capital,latitude,longitude,equality_score,lgbti_same_sex_unions,lgbti_criminalization,population,seo_indexable,updated_at',
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const name = stringField(row, 'name') ?? slug;
  // Prefer the editorial long-form (richer, queer-specific) over the bare
  // description, except when the reader's locale has a translated description:
  // the long-form and hook are English-only.
  const translation = descriptionTranslation(row, locale);
  const description =
    translation.text ?? stringField(row, 'editorial_long') ?? stringField(row, 'description') ?? '';
  const hook = translation.text
    ? null
    : hookWithCurrentLegalYear(stringField(row, 'editorial_hook'), row);
  const image = stringField(row, 'image_url');
  const unions = stringField(row, 'lgbti_same_sex_unions');
  const capital = stringField(row, 'capital');

  const meta: RouteMeta = {
    title: truncate(`LGBTQ+ rights & travel — ${name}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      hook ||
        descriptionSummary(description) ||
        `LGBTQ+ legal status, safety, venues and travel guide for ${name}.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>LGBTQ+ guide to ${escape(name)}</h1>
      ${capital ? `<p><strong>Capital:</strong> ${escape(capital)}</p>` : ''}
      ${unions ? `<p><strong>Same-sex unions:</strong> ${escape(unions)}</p>` : ''}
      ${description ? paragraphsHtmlLinked(description, glossary) : `<p>Country profile, legal status and travel notes for ${escape(name)}.</p>`}
      <section><h2>Plan your trip</h2><p>Read the <a href="/travel">global travel safety guide</a>, browse <a href="/places">cities and queer villages</a>, and check <a href="/help">crisis hotlines</a> before you go.</p></section>
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/places">Places</a></li>
        <li><a href="/travel">Travel</a></li>
        <li><a href="/venues">Venues</a></li>
      </ul>
    </nav>
  </main>`;

  const countryLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Country',
    name,
    identifier: stringField(row, 'code'),
    description: descriptionSummary(description) || undefined,
    image,
    url: `${SITE_ORIGIN}${pathname}`,
  };

  // `countries` carries seo_indexable and this renderer ignored it — the same
  // omission as personalityDetail, villageDetail, tagDetail, eventDetail and
  // cityDetail. Found 2026-08-29 while fixing the last two.
  const heroPreload = destinationHeroPreload(cityOrCountryHeroUrl('country', row));
  return {
    meta,
    body,
    jsonLd: renderLd(prune(countryLd)),
    indexable: row.seo_indexable !== false,
    preloads: heroPreload ? [heroPreload] : undefined,
    translatedLocales: translation.locales,
  };
}

// Hotels — /hotels/:slug

async function hotelDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  const rows = await fetchRows(
    env,
    'hotels',
    'name,slug,description,address,city,country,latitude,longitude,images,hotel_type,star_rating,price_range,amenities,booking_url,phone,website,queer_safety_notes,lgbtq_friendly,updated_at,seo_indexable,cities(slug,seo_indexable,duplicate_of_id,shell_status)',
    // archived_at — service-role read, RLS does not apply. See newsDetail.
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null&archived_at=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const name = stringField(row, 'name') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const city = stringField(row, 'city');
  const country = stringField(row, 'country');
  const safetyNotes = stringField(row, 'queer_safety_notes');

  const meta: RouteMeta = {
    title: truncate(`${name}${city ? ` — ${city}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      descriptionSummary(description) ||
        `LGBTQ+ friendly hotel${city ? ` in ${city}` : ''} on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage((arrayField(row, 'images')?.[0] as string) ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${city ? `<p><strong>${escape([stringField(row, 'address'), city, country].filter(Boolean).join(', '))}</strong></p>` : ''}
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${safetyNotes ? `<section><h2>Queer safety notes</h2>${paragraphsHtmlLinked(safetyNotes, glossary)}</section>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/hotels">All hotels</a></li>
        ${cityLinkItem(row, city)}
        <li><a href="/travel">Travel</a></li>
      </ul>
    </nav>
  </main>`;

  const lodgingLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name,
    description: descriptionSummary(description) || undefined,
    url: `${SITE_ORIGIN}${pathname}`,
    address:
      stringField(row, 'address') || city
        ? {
            '@type': 'PostalAddress',
            streetAddress: stringField(row, 'address'),
            addressLocality: city,
            addressRegion: stringField(row, 'state'),
            postalCode: stringField(row, 'postal_code'),
            addressCountry: country,
          }
        : undefined,
    geo:
      numField(row, 'latitude') !== undefined && numField(row, 'longitude') !== undefined
        ? {
            '@type': 'GeoCoordinates',
            latitude: numField(row, 'latitude'),
            longitude: numField(row, 'longitude'),
          }
        : undefined,
    image: arrayField(row, 'images')?.[0],
    starRating: numField(row, 'star_rating')
      ? { '@type': 'Rating', ratingValue: numField(row, 'star_rating') }
      : undefined,
    telephone: stringField(row, 'phone'),
    priceRange:
      numField(row, 'price_range') !== undefined
        ? '$'.repeat(numField(row, 'price_range') as number)
        : undefined,
    sameAs: stringField(row, 'website') ? [stringField(row, 'website')] : undefined,
  };

  // `hotels.seo_indexable` has existed all along and this renderer read neither
  // the column nor returned the flag, so every hotel page was served indexable
  // no matter what the database said. Seventh instance of this class, after
  // personality, village, tag, city, event and country — which is why
  // detailIndexableGate.test.ts asserts the pairing for every builder rather
  // than for the one just fixed.
  return { meta, body, jsonLd: renderLd(prune(lodgingLd)), indexable: row.seo_indexable !== false };
}

// Queer villages — /villages/:slug

/**
 * /place/:slug — a landmark (memorial, monument, plaque, park) on the geo spine.
 *
 * fetchRows runs as the service role, so every visibility rule is repeated in
 * the query: anon RLS hides safety-gated rows and the review filter lives on
 * the profile. Without this renderer a crawler got the bare SPA shell with the
 * homepage title for every landmark in sitemap-landmarks.xml.
 */
async function placeDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'geo_places',
    'id,name,slug,description,latitude,longitude,image_url,seo_indexable,safety_gated,city_id,parent_id,parent_type,geo_landmark_profiles!inner(landmark_kind,address,website,accessibility_notes,needs_review,long_description,sources)',
    `slug=eq.${encodeURIComponent(slug)}&place_type=eq.landmark&duplicate_of_id=is.null&geo_landmark_profiles.needs_review=eq.false`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;
  // Signed-in members can open a gated landmark in the SPA; the edge must not
  // hard-404 it, and must not print it either.
  if (row.safety_gated === true) return gatedDetailResult();
  const profileRaw = row.geo_landmark_profiles as unknown;
  const profile = (Array.isArray(profileRaw) ? profileRaw[0] : (profileRaw ?? {})) as Record<
    string,
    unknown
  >;

  const name = stringField(row, 'name') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const address = stringField(profile, 'address');
  const website = stringField(profile, 'website');
  const accessibility = stringField(profile, 'accessibility_notes');
  const longDescription = stringField(profile, 'long_description');
  const sources = (Array.isArray(profile.sources) ? profile.sources : []).filter(
    (src): src is { title: string; url: string } =>
      !!src &&
      typeof (src as { title?: unknown }).title === 'string' &&
      typeof (src as { url?: unknown }).url === 'string' &&
      /^https:\/\//.test((src as { url: string }).url),
  );
  const kind = stringField(profile, 'landmark_kind') ?? 'landmark';
  const kindLabel =
    kind === 'landmark' || kind === 'other' ? 'Landmark' : kind[0].toUpperCase() + kind.slice(1);
  const lat = numField(row, 'latitude');
  const lng = numField(row, 'longitude');
  const image = stringField(row, 'image_url');

  const cityId = stringField(row, 'city_id');
  const [city] = cityId
    ? await fetchRows(
        env,
        'geo_places',
        'name,slug,seo_indexable',
        `id=eq.${cityId}&duplicate_of_id=is.null`,
        1,
      ).catch(() => [])
    : [];
  const cityName = city ? stringField(city, 'name') : undefined;
  const citySlug = city && city.seo_indexable !== false ? stringField(city, 'slug') : undefined;
  const parentId = stringField(row, 'parent_id');
  const [village] =
    parentId && row.parent_type === 'village'
      ? await fetchRows(
          env,
          'geo_places',
          'name,slug',
          `id=eq.${parentId}&duplicate_of_id=is.null`,
          1,
        ).catch(() => [])
      : [];
  const villageName = village ? stringField(village, 'name') : undefined;
  const villageSlug = village ? stringField(village, 'slug') : undefined;
  const where = [villageName, cityName].filter(Boolean).join(', ');

  const meta: RouteMeta = {
    title: truncate(
      `${name}${cityName ? `, ${cityName}` : ''} — ${kindLabel}${TITLE_SUFFIX}`,
      MAX_TITLE,
    ),
    description: truncate(
      descriptionSummary(description) ||
        `${name}: ${kindLabel.toLowerCase()}${where ? ` in ${where}` : ''}.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const safeWebsite = website && /^https?:\/\//i.test(website) ? website : undefined;
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      <p>${escape(kindLabel)}${where ? ` in ${escape(where)}` : ''}</p>
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${longDescription ? `<section><h2>About</h2>${paragraphsHtmlLinked(longDescription, glossary)}</section>` : ''}
      ${
        sources.length > 0
          ? `<section><h2>Sources</h2><ul>${sources
              .map(
                (src) =>
                  `<li><a href="${escape(src.url)}" rel="nofollow noopener">${escape(src.title)}</a></li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
      ${
        address || safeWebsite || accessibility
          ? `<section><h2>Visiting</h2><dl>${address ? `<dt>Address</dt><dd>${escape(address)}</dd>` : ''}${
              safeWebsite
                ? `<dt>Website</dt><dd><a href="${escape(safeWebsite)}" rel="nofollow noopener">${escape(safeWebsite.replace(/^https?:\/\//, ''))}</a></dd>`
                : ''
            }${accessibility ? `<dt>Accessibility</dt><dd>${escape(accessibility)}</dd>` : ''}</dl></section>`
          : ''
      }
    </article>
    <nav aria-label="Site sections">
      <ul>
        ${villageSlug ? `<li><a href="/villages/${encodeURIComponent(villageSlug)}">More in ${escape(villageName ?? villageSlug)}</a></li>` : ''}
        ${citySlug ? `<li><a href="/city/${encodeURIComponent(citySlug)}">More in ${escape(cityName ?? citySlug)}</a></li>` : ''}
        <li><a href="/places">Places</a></li>
      </ul>
    </nav>
  </main>`;

  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LandmarksOrHistoricalBuildings',
    name,
    description: descriptionSummary(description) || undefined,
    url: `${SITE_ORIGIN}${pathname}`,
    image,
    sameAs: safeWebsite,
    address: address
      ? { '@type': 'PostalAddress', streetAddress: address, addressLocality: cityName }
      : undefined,
    geo:
      lat !== undefined && lng !== undefined
        ? { '@type': 'GeoCoordinates', latitude: lat, longitude: lng }
        : undefined,
  };

  // Same bar as src/lib/landmarkContent.ts: a page that says neither why the
  // place matters nor where it is stays out of the index.
  const useful =
    Boolean(description.trim()) || Boolean(address) || (lat !== undefined && lng !== undefined);
  return {
    meta,
    body,
    jsonLd: renderLd(prune(ld)),
    indexable: row.seo_indexable !== false && useful,
  };
}

async function villageDetail(
  env: Env,
  slug: string,
  pathname: string,
  locale?: string | null,
): Promise<DetailResult | null> {
  // duplicate_of_id=is.null — see the identical comment in venueDetail.
  const rows = await fetchRows(
    env,
    'queer_villages',
    'id,name,slug,description,description_i18n,history,latitude,longitude,images,image_url,notable_landmarks,website,updated_at,seo_indexable,cities(name,slug,seo_indexable,duplicate_of_id,shell_status)',
    `slug=eq.${encodeURIComponent(slug)}&duplicate_of_id=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const name = stringField(row, 'name') ?? slug;
  const translation = descriptionTranslation(row, locale);
  const description = translation.text ?? stringField(row, 'description') ?? '';
  const history = stringField(row, 'history') ?? '';
  const landmarks = arrayField(row, 'notable_landmarks') ?? [];
  const image =
    stringField(row, 'image_url') ?? (arrayField(row, 'images')?.[0] as string | undefined);

  const meta: RouteMeta = {
    title: truncate(`${name} — Queer village${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      descriptionSummary(description) ||
        `${name} — historic queer neighborhood and travel destination on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const landmarksList = landmarks
    .filter((l): l is string => typeof l === 'string' && l.length > 0)
    .map((l) => `<li>${escape(l)}</li>`)
    .join('\n        ');

  const villageId = stringField(row, 'id');
  const venues = villageId
    ? await fetchRows(
        env,
        'venues',
        'name,slug',
        `queer_village_id=eq.${villageId}&slug=not.is.null&seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null&review_status=neq.archived&closed_at=is.null`,
        24,
        'quality_score.desc.nullslast,slug.asc',
      ).catch(() => [])
    : [];
  const venuesList = venues
    .filter((v) => stringField(v, 'slug'))
    .map(
      (v) =>
        `<li><a href="/venues/${encodeURIComponent(String(v.slug))}">${escape(String(v.name ?? v.slug))}</a></li>`,
    )
    .join('\n');
  const cityName = stringField((row.cities ?? {}) as Record<string, unknown>, 'name');
  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${history ? `<section><h2>History</h2>${paragraphsHtmlLinked(history, glossary)}</section>` : ''}
      ${landmarksList ? `<section><h2>Notable landmarks</h2><ul>\n        ${landmarksList}\n      </ul></section>` : ''}
      ${venuesList ? `<section><h2>Places in ${escape(name)}</h2><ul>${venuesList}</ul></section>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        ${cityLinkItem(row, cityName)}
        <li><a href="/cities">All cities</a></li>
        <li><a href="/travel">Travel</a></li>
      </ul>
    </nav>
  </main>`;

  const placeLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TouristDestination',
    name,
    description: descriptionSummary(description) || undefined,
    url: translation.text && locale ? localizedUrl(locale, pathname) : `${SITE_ORIGIN}${pathname}`,
    image,
    geo:
      numField(row, 'latitude') !== undefined && numField(row, 'longitude') !== undefined
        ? {
            '@type': 'GeoCoordinates',
            latitude: numField(row, 'latitude'),
            longitude: numField(row, 'longitude'),
          }
        : undefined,
  };

  // seo_indexable was missing from both the select list and this return until
  // 2026-08-24, so every village page was indexable no matter what the column
  // said — the same hole personalityDetail had (see the comment at its return).
  // run_village_trust_recompute now sets the column false for the zero-content
  // 'ghost' tier, and this is the half that makes that visible to crawlers.
  // The page's hero reads village.image_url only (QueerVillageDetail), not the
  // images[] fallback the og:image above uses, so the preload does the same.
  const heroPreload = destinationHeroPreload(stringField(row, 'image_url'));
  return {
    meta,
    body,
    jsonLd: renderLd(prune(placeLd)),
    indexable: row.seo_indexable !== false,
    translatedLocales: translation.locales,
    preloads: heroPreload ? [heroPreload] : undefined,
  };
}

// Tags — /tags/:slug

/** The image a tag may put in og:image, or null for the site card. */
export function tagOgImage(
  row: {
    image_url?: unknown;
    image_explicit?: unknown;
    is_adult?: unknown;
  } | null,
): string | null {
  if (
    !row ||
    row.is_adult === true ||
    row.image_explicit === true ||
    row.image_url === SUPERSEDED_SALON_PHOTO
  )
    return null;
  return typeof row.image_url === 'string' && /^https:\/\//.test(row.image_url)
    ? row.image_url
    : null;
}

/**
 * Mirror of the SQL `public.tag_is_anon_gated(is_sensitive, verification_status)`
 * (20261220113000), which is also what `unified_tags_public_gated_read` is
 * written through. Keep the three in step: this is the only copy RLS cannot
 * enforce for us.
 *
 * It is needed because `fetchRows` PREFERS the service-role key, which bypasses
 * RLS entirely. On prod the Pages function has only the anon key, so a gated tag
 * already comes back as `null` and the `isGatedEntity` branch handles it — but
 * that is an accident of which secret is bound, not a guarantee. With a
 * service-role key configured (previews, local) the row arrives in full and this
 * is the only thing standing between an unreviewed explicit definition and the
 * crawler-visible `<article>` body. `seo_indexable=false` alone is not enough:
 * it suppresses indexing, not the prose we hand over.
 *
 * NULL `verification_status` means UNVERIFIED, not "not gated" — the SQL policy
 * denies on it (`= any(...)` yields NULL, not false), so the default here must
 * deny too.
 */
export function tagIsAnonGated(row: {
  is_sensitive?: unknown;
  verification_status?: unknown;
}): boolean {
  if (row.is_sensitive !== true) return false;
  const status = typeof row.verification_status === 'string' ? row.verification_status : '';
  return status !== 'reviewed' && status !== 'locked';
}

async function tagDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  // status=eq.active mirrors fetchTagWithCategories in src/hooks/usePageFetchers.ts,
  // and is the same trick as venueDetail's duplicate_of_id=is.null above: a merged
  // or deprecated tag keeps its row at its old slug, so without this filter the
  // edge happily titled `<title>Rack | Queer Guide</title>` while the SPA rendered
  // "No such term" underneath it — a soft 404 on every one of the 144 merged and
  // 5,802 deprecated tags. Excluding them here lets the caller's `!detail` check
  // fall through to resolveSlugRedirect (301 for the 127 that have a live
  // canonical) and then to the hard 404 (correct for a retired concept).
  const rows = await fetchRows(
    env,
    'unified_tags',
    'id,name,slug,description,short_description,long_description,category,wikipedia_url,wikidata_id,seo_indexable,is_sensitive,verification_status,updated_at,image_url,image_explicit,is_adult',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.active`,
    1,
  );
  const row = rows[0] ?? null;
  // Same two lines as milestoneDetail/guideDetail, for the tag gate rather than
  // the safety gate. A null here is ambiguous under the anon key — the row may
  // exist and be hidden — so ask the boolean RPC before conceding a 404. That
  // matters more than it looks: `!detail` on a detail path makes the middleware
  // emit a REAL 404, so without this the SPA never mounts and the sign-in gate
  // added in src/pages/TagDetail.tsx could never be reached on a hard load.
  // Measured on prod 2026-09-03: /tags/footjob answered 404 to a browser UA.
  //
  // A merged or deprecated tag is excluded by `status='active'` on both sides,
  // so it still falls through to resolveSlugRedirect's 301.
  if (!row) return (await isGatedEntity(env, 'tag', slug)) ? gatedDetailResult() : null;
  if (tagIsAnonGated(row)) return gatedDetailResult();

  // Curated legal citations for law tags. The SPA renders these into its own
  // DefinedTerm, but a crawler that does not run JS only ever sees THIS one, so
  // it has to be built here too or the citation is invisible to exactly the
  // consumer JSON-LD exists for.
  //
  // `is_public=eq.true` is MANDATORY and is not a duplicate of the RLS policy:
  // fetchRows authenticates with the service role, which bypasses RLS entirely,
  // so without it this would publish all ~8,700 wikipedia/wikidata backfill rows
  // as legal citations. Same trap as the draft-personalities leak.
  const tagId = stringField(row, 'id');
  //
  // `source_type` is selected because since 20261013110300 this table publishes
  // TWO kinds of citation. Clinical guidance is not law, so it gets its own
  // heading and its own JSON-LD node type below — rendering the UCSF trans care
  // guidelines under "Source of law" would tell a crawler they are a legal
  // instrument.
  const publishedRows = tagId
    ? await fetchRows(
        env,
        'tag_sources',
        'source_type,official_title,source_url,jurisdiction,adopted_year,instrument_status',
        `tag_id=eq.${encodeURIComponent(tagId)}&is_public=eq.true`,
        10,
      )
    : [];
  const allCitations = publishedRows
    .map((r) => ({
      type: stringField(r, 'source_type'),
      title: stringField(r, 'official_title'),
      url: stringField(r, 'source_url'),
      juris: stringField(r, 'jurisdiction'),
      status: stringField(r, 'instrument_status'),
      year: numField(r, 'adopted_year'),
    }))
    .filter((c): c is typeof c & { title: string; url: string } => Boolean(c.title && c.url));
  // ALLOWLISTS, not "everything that is not clinical". The legal set was a denylist
  // (`!== 'clinical_guideline'`), so adding a third publishable type put it under the
  // "Source of law" heading below with no code change at all — which for the
  // Yogyakarta Principles would tell a crawler that a document adopted by an experts'
  // meeting is state-adopted law. Naming each set means a NEW type renders in no
  // section until someone gives it one, which is the safe direction to fail in.
  //
  // These three arrays mirror LEGAL_SOURCE_TYPES / CLINICAL_SOURCE_TYPES /
  // SOFT_LAW_SOURCE_TYPES in src/hooks/useTagSources.ts. They are duplicated rather
  // than imported because tsconfig.functions.json is `"include": ["functions"]` and
  // cannot see src/; the two copies are pinned together by
  // src/hooks/__tests__/tagSourceVocabulary.test.ts, which reads this file.
  const LEGAL_TYPES = ['statute', 'treaty', 'case_law', 'constitution', 'resolution'];
  const CLINICAL_TYPES = ['clinical_guideline'];
  const SOFT_LAW_TYPES = ['soft_law'];
  const citations = allCitations.filter((c) => c.type && LEGAL_TYPES.includes(c.type));
  const clinicalCitations = allCitations.filter((c) => c.type && CLINICAL_TYPES.includes(c.type));
  const softLawCitations = allCitations.filter((c) => c.type && SOFT_LAW_TYPES.includes(c.type));

  const name = stringField(row, 'name') ?? slug;
  // TWO FIELDS, NOT ONE — they had been the same variable, with
  // `long_description` first, so the 155-char meta description was a
  // mid-sentence slice of the wiki body ("…the average survival time…") on
  // every tag that has one. Worse, src/pages/TagDetail.tsx's useMeta picks
  // `description` FIRST, so the crawler and the reader were served different
  // fields for the same URL — the inverse of the byte-identical-title fix
  // noted above, and invisible unless the two are compared directly.
  //
  // On /tags/hiv that meant humans read "with effective treatment … cannot be
  // transmitted sexually" while Google indexed "without treatment, the average
  // survival time … is 9 to 11 years". A stigma difference, not a cosmetic one.
  const article =
    stringField(row, 'long_description') ??
    stringField(row, 'description') ??
    stringField(row, 'short_description') ??
    '';
  // Precedence mirrors the SPA's useMeta exactly. A meta description wants the
  // curated one-liner; the crawler-visible <article> below still gets the long
  // prose, which is what it is for.
  const summary =
    stringField(row, 'description') ??
    stringField(row, 'short_description') ??
    stringField(row, 'long_description') ??
    '';
  const category = stringField(row, 'category');

  const meta: RouteMeta = {
    // Byte-identical to the SPA's `useMeta({ title: tag.name })`. The edge used
    // to append "— Topic", so a crawler and a reader saw two different titles
    // for the same URL.
    title: truncate(`${name}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      summary || `Articles, venues and events about ${name} on Queer Guide.`,
      MAX_DESC,
    ),
    // The term's own reviewed photo, mirroring the SPA's useMeta. Adult terms
    // and images flagged explicit keep the site card: a link preview is shown
    // outside the age gate.
    ogImage: safeOgImage(tagOgImage(row) ?? DEFAULT_OG_IMAGE),
  };

  const [glossary, linkedContent] = await Promise.all([
    getGlossaryVocabulary(env),
    // Best-effort: a failed content lookup must leave the definition page
    // intact, not blank it.
    tagId ? tagLinkedContentHtml(env, tagId, name).catch(() => '') : Promise.resolve(''),
  ]);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${category ? `<p><strong>Category:</strong> ${escape(category)}</p>` : ''}
      ${article ? paragraphsHtmlLinked(article, glossary, { currentSlug: slug }) : `<p>Browse content tagged ${escape(name)} on Queer Guide.</p>`}
      ${
        citations.length
          ? `<section><h2>Source of law</h2><ul>${citations
              .map(
                (c) =>
                  `<li><a href="${escape(c.url)}" rel="noopener">${escape(c.title)}</a>${
                    c.juris ? ` — ${escape(c.juris === 'INT' ? 'International' : c.juris)}` : ''
                  }${c.year ? ` (${c.year})` : ''}${
                    c.status ? ` — ${escape(LAW_STATUS_LABEL[c.status] ?? c.status)}` : ''
                  }</li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
      ${
        clinicalCitations.length
          ? `<section><h2>Clinical guidance</h2><ul>${clinicalCitations
              .map(
                (c) =>
                  `<li><a href="${escape(c.url)}" rel="noopener">${escape(c.title)}</a>${
                    c.year ? ` (${c.year} edition)` : ''
                  }</li>`,
              )
              .join('')}</ul></section>`
          : ''
      }
      ${
        softLawCitations.length
          ? `<section><h2>Guiding principles</h2><ul>${softLawCitations
              .map(
                (c) =>
                  `<li><a href="${escape(c.url)}" rel="noopener">${escape(c.title)}</a>${
                    c.year ? ` (adopted ${c.year})` : ''
                  }</li>`,
              )
              .join(
                '',
              )}</ul><p>Adopted by legal experts rather than by states: widely cited, not directly enforceable.</p></section>`
          : ''
      }
      ${linkedContent}
      ${stringField(row, 'wikipedia_url') ? `<p><a href="${escape(stringField(row, 'wikipedia_url')!)}" rel="noopener">Read more on Wikipedia</a></p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/tags">Glossary</a></li>
        <li><a href="/news">Related news</a></li>
        <li><a href="/blog">Long-form essays</a></li>
      </ul>
    </nav>
  </main>`;

  const thingLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name,
    // Summary, not the article: src/lib/tags/tagJsonLd.ts is fed the SPA's
    // summary-first `description`, and the two DefinedTerm documents for one
    // URL must not disagree.
    description: summary || undefined,
    url: `${SITE_ORIGIN}${pathname}`,
    inDefinedTermSet: {
      '@type': 'DefinedTermSet',
      name: 'Queer Guide Glossary',
      url: `${SITE_ORIGIN}/tags`,
    },
    sameAs: [stringField(row, 'wikipedia_url'), ...allCitations.map((c) => c.url)].filter(Boolean)
      .length
      ? [stringField(row, 'wikipedia_url'), ...allCitations.map((c) => c.url)].filter(Boolean)
      : undefined,
    identifier: stringField(row, 'wikidata_id'),
    // No `legislationDate` / `datePublished`: schema.org types both as a Date and
    // only a year is held, so emitting one would assert a precision we do not
    // have. Kept deliberately identical to src/lib/tags/tagJsonLd.ts — including
    // the split by kind, since clinical guidance emitted as `Legislation` would
    // tell a crawler the UCSF guidelines are law.
    citation: allCitations.length
      ? allCitations.map((c) =>
          c.type === 'clinical_guideline'
            ? { '@type': 'CreativeWork', name: c.title, url: c.url }
            : {
                '@type': 'Legislation',
                name: c.title,
                url: c.url,
                legislationJurisdiction: c.juris || undefined,
              },
        )
      : undefined,
  };

  // Honour the row's own SEO gate. Omitting this made every tag page
  // unconditionally indexable to crawlers NO MATTER WHAT seo_indexable said —
  // the same hole personalityDetail and villageDetail each had, and it silently
  // defeated both writers of the column: run_tag_thin_page_reindex
  // (20260921110000) and the 304-page verbatim-overlap deindex
  // (20261007160100). Measured on prod before this fix: /tags/fetish,
  // /tags/felching, /tags/compersion, /tags/hentai and /tags/gooning all had
  // seo_indexable=false in the database and served NO robots meta at all.
  return { meta, body, jsonLd: renderLd(prune(thingLd)), indexable: row.seo_indexable !== false };
}

// Milestones — queer-history timeline entries at /history/:slug

async function milestoneDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'milestones',
    'title,slug,description,date,date_precision,date_end,date_end_precision,location,region,city_name,country_name,category,impact,significance,sources,image_url,seo_indexable,safety_gated,updated_at',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.published&duplicate_of_id=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return (await isGatedEntity(env, 'milestone', slug)) ? gatedDetailResult() : null;
  if (row.safety_gated === true) return gatedDetailResult();

  const title = stringField(row, 'title') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const date = stringField(row, 'date') ?? '';
  const precision = stringField(row, 'date_precision') ?? 'day';
  const year = date.slice(0, 4);
  const cityName = stringField(row, 'city_name');
  const countryName = stringField(row, 'country_name');
  const place = [cityName, countryName].filter(Boolean).join(', ');
  const image = stringField(row, 'image_url');
  const sources = Array.isArray(row.sources) ? (row.sources as Array<Record<string, unknown>>) : [];
  const sourceUrls = sources
    .map((sRow) => (typeof sRow.url === 'string' ? sRow.url : null))
    .filter((u): u is string => Boolean(u));

  const meta: RouteMeta = {
    title: truncate(`${title} (${year}) — Queer History${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      descriptionSummary(description) ||
        `${title} (${year}) — a milestone of queer history on Queer Guide.`,
      MAX_DESC,
    ),
    ogImage: safeOgImage(image ?? DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      <p><strong>${escape(precision === 'year' ? year : date)}</strong>${place ? ` — ${escape(place)}` : ''}</p>
      ${description ? paragraphsHtmlLinked(description, glossary) : ''}
      ${sources.length ? `<h2>Sources</h2><ul>${sources.map((sRow) => `<li>${typeof sRow.url === 'string' ? `<a href="${escape(sRow.url)}" rel="nofollow noopener">${escape(String(sRow.label ?? sRow.url))}</a>` : escape(String(sRow.label ?? ''))}</li>`).join('')}</ul>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/history">Queer history timeline</a></li>
        <li><a href="/personalities">Personalities</a></li>
      </ul>
    </nav>
  </main>`;

  // ISO-8601 reduced precision: year-only dates emit "1969" (valid, honest).
  const reduce = (d: string, p: string) =>
    p === 'year' ? d.slice(0, 4) : p === 'month' ? d.slice(0, 7) : d;
  const isoDate = reduce(date, precision);
  const dateEndRaw = stringField(row, 'date_end');
  const dateEnd = dateEndRaw
    ? reduce(dateEndRaw, stringField(row, 'date_end_precision') ?? precision)
    : undefined;
  const eventLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: title,
    startDate: isoDate,
    endDate: dateEnd ?? undefined,
    description: descriptionSummary(description) || undefined,
    image,
    location: place
      ? {
          '@type': 'Place',
          name: stringField(row, 'location') ?? place,
          // Structured, as in the SPA's block (src/pages/MilestoneDetail.meta.ts).
          address: {
            '@type': 'PostalAddress',
            addressLocality: cityName,
            addressCountry: countryName,
          },
        }
      : undefined,
    sameAs: sourceUrls.length ? sourceUrls : undefined,
    url: `${SITE_ORIGIN}${pathname}`,
  };

  return { meta, body, jsonLd: renderLd(prune(eventLd)), indexable: row.seo_indexable === true };
}

// Guides (unified editorial family: guide | list | quest)

async function guideDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'guides',
    'title,slug,format,dek,intro_md,hero_image_path,category,reading_time_min,pick_count,published_at,updated_at,safety_gated',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.published`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return (await isGatedEntity(env, 'guide', slug)) ? gatedDetailResult() : null;
  if (row.safety_gated === true) return gatedDetailResult();

  const title = stringField(row, 'title') ?? slug;
  const dek = stringField(row, 'dek');
  const intro = stringField(row, 'intro_md') ?? '';
  const format = stringField(row, 'format') ?? 'guide';
  const formatLabel =
    format === 'quest' ? 'Community quest' : format === 'list' ? 'Curated list' : 'Guide';
  const picks = numField(row, 'pick_count');
  const hero = stringField(row, 'hero_image_path');

  const meta: RouteMeta = {
    title: truncate(`${title}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      dek ??
        (intro
          ? collapseWs(stripHtml(intro))
          : `${formatLabel} on Queer Guide${picks ? ` — ${picks} picks` : ''}.`),
      MAX_DESC,
    ),
    ogImage: safeOgImage(hero && /^https?:\/\//.test(hero) ? hero : DEFAULT_OG_IMAGE),
  };

  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      ${dek ? `<p><em>${escape(dek)}</em></p>` : ''}
      ${intro ? paragraphsHtmlLinked(intro, glossary) : ''}
      ${picks ? `<p>${picks} picks in this ${escape(formatLabel.toLowerCase())}.</p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/guides">All guides</a></li>
        <li><a href="/venues">Venues</a></li>
        <li><a href="/events">Events</a></li>
      </ul>
    </nav>
  </main>`;

  const articleLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description: meta.description,
    image: meta.ogImage,
    datePublished: stringField(row, 'published_at'),
    dateModified: stringField(row, 'updated_at'),
    author: { '@type': 'Organization', name: 'Queer Guide' },
    url: `${SITE_ORIGIN}${pathname}`,
  };

  return { meta, body, jsonLd: renderLd(prune(articleLd)), indexable: true, ogType: 'article' };
}

// Observances (/days/:slug) — annual awareness days. fetchRows runs as service_role,
// so RLS filters nothing here: unpublished observances and safety-gated events are
// excluded in the query itself, never left to the policies.

/** Pure: the reader-facing date for one rule row, e.g. "1 December 2026". */
export function observanceDateLabel(starts: string, ends: string): string {
  const fmt = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  return starts === ends ? fmt(starts) : `${fmt(starts)} – ${fmt(ends)}`;
}

async function observanceDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'observances',
    'id,slug,name,tone,summary,body,founded_year,window_days_before,window_days_after,updated_at',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.published`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const id = stringField(row, 'id')!;
  const name = stringField(row, 'name') ?? slug;
  const summary = stringField(row, 'summary') ?? '';
  const tone = stringField(row, 'tone');
  const dates = await fetchRows(
    env,
    'rpc/observance_next_dates',
    'country_id,country_name,starts,ends',
    `p_observance_id=${id}`,
    50,
    'starts.asc',
  );
  // the global rule (no country) first, else the earliest regional rule; the event
  // window spans every rule, the same range the SPA hub fetches (eventWindow)
  const primary = dates.find((d) => !d.country_id) ?? dates[0] ?? null;
  const starts = primary ? stringField(primary, 'starts') : null;
  const ends = primary ? (stringField(primary, 'ends') ?? starts) : null;
  const allStarts = dates.map((d) => stringField(d, 'starts')).filter((v): v is string => !!v);
  const allEnds = dates
    .map((d) => stringField(d, 'ends') ?? stringField(d, 'starts'))
    .filter((v): v is string => !!v);
  const winFrom = allStarts.sort()[0] ?? null;
  const winTo = allEnds.sort().at(-1) ?? null;

  let events: Record<string, unknown>[] = [];
  if (winFrom && winTo) {
    const shift = (iso: string, days: number) =>
      new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const from = shift(winFrom, -(numField(row, 'window_days_before') ?? 0));
    const to = shift(winTo, numField(row, 'window_days_after') ?? 0);
    events = await fetchRows(
      env,
      'event_observances',
      'events!inner(title,slug,start_date,date_status,city,country,safety_gated,duplicate_of_id)',
      `observance_id=eq.${id}&status=eq.linked&events.is_public=eq.true&events.safety_gated=eq.false&events.duplicate_of_id=is.null&events.start_date=gte.${from}T00:00:00Z&events.start_date=lte.${to}T23:59:59Z`,
      100,
      'created_at.asc',
    );
  }
  const eventRows = events
    .map((r) => r.events as Record<string, unknown> | undefined)
    .filter((e): e is Record<string, unknown> => !!e && !!stringField(e, 'slug'))
    .sort((a, b) =>
      (stringField(a, 'start_date') ?? '').localeCompare(stringField(b, 'start_date') ?? ''),
    );

  const dateLine = starts && ends ? observanceDateLabel(starts, ends) : '';
  const regional = dates
    .filter((d) => d.country_id && stringField(d, 'country_name'))
    .map(
      (d) =>
        `<li>${escape(stringField(d, 'country_name')!)}: ${escape(
          observanceDateLabel(
            stringField(d, 'starts')!,
            stringField(d, 'ends') ?? stringField(d, 'starts')!,
          ),
        )}</li>`,
    )
    .join('');

  const meta: RouteMeta = {
    title: truncate(`${name}${dateLine ? ` · ${dateLine}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(summary || `${name}: what it marks and events near you.`, MAX_DESC),
    ogImage: DEFAULT_OG_IMAGE,
  };

  const items = eventRows
    .map(
      (e) =>
        `<li><a href="/events/${encodeURIComponent(stringField(e, 'slug')!)}">${escape(
          stringField(e, 'title') ?? '',
        )}</a> — ${escape(
          e.date_status === 'projected'
            ? expectedMonthLabel(e)
            : (stringField(e, 'start_date') ?? '').slice(0, 10),
        )}${stringField(e, 'city') ? `, ${escape(stringField(e, 'city')!)}` : ''}</li>`,
    )
    .join('');
  const glossary = await getGlossaryVocabulary(env);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${dateLine ? `<p><strong>${escape(dateLine)}</strong></p>` : ''}
      ${regional ? `<ul>${regional}</ul>` : ''}
      ${summary ? `<p>${escape(summary)}</p>` : ''}
      ${stringField(row, 'body') ? paragraphsHtmlLinked(stringField(row, 'body')!, glossary) : ''}
      ${items ? `<h2>Events</h2><ul>${items}</ul>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/days">All awareness days</a></li>
        <li><a href="/events">Events</a></li>
        ${tone === 'memorial' ? '<li><a href="/help">Crisis support</a></li>' : ''}
      </ul>
    </nav>
  </main>`;

  const url = `${SITE_ORIGIN}${pathname}`;
  const pageLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name,
    description: meta.description,
    url,
    mainEntity: eventRows.length
      ? {
          '@type': 'ItemList',
          name: `${name} events`,
          numberOfItems: eventRows.length,
          itemListElement: eventRows.map((e, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${SITE_ORIGIN}/events/${stringField(e, 'slug')}`,
            name: stringField(e, 'title'),
          })),
        }
      : undefined,
  };

  return { meta, body, jsonLd: renderLd(prune(pageLd)), indexable: true };
}

// Festival brands (/festivals/:slug) — "Folsom Europe" and its yearly editions.

async function festivalDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  // festivals_crawlable applies the safety gate live (location_is_high_risk);
  // fetchRows runs as service_role, so RLS on the base table filters nothing.
  const rows = await fetchRows(
    env,
    'festivals_crawlable',
    'id,name,slug,description,city,country,festival_type,updated_at',
    `slug=eq.${encodeURIComponent(slug)}`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) {
    // Only a LISTED brand is a gated one. An unlisted brand (off-topic, or a
    // duplicate merged into another) is not hidden behind sign-in, it is gone:
    // returning null lets the middleware try festival_slug_redirects (301 to
    // the kept brand) and otherwise 404. Counting unlisted rows here served
    // "Sign in to view" for /festivals/venice-carnival.
    const exists = await fetchRows(
      env,
      'festivals',
      'id',
      `slug=eq.${encodeURIComponent(slug)}&listed=eq.true`,
      1,
    );
    return exists.length > 0 ? gatedDetailResult() : null;
  }

  const name = stringField(row, 'name') ?? slug;
  const place = [stringField(row, 'city'), stringField(row, 'country')].filter(Boolean).join(', ');
  const editions = await fetchRows(
    env,
    'events',
    'title,slug,start_date,end_date,date_status,programme_size,start_date_precision:field_provenance->start_date->>precision,start_time_status:field_provenance->start_date->>time_status,end_date_precision:field_provenance->end_date->>precision',
    `festival_id=eq.${stringField(row, 'id')}&duplicate_of_id=is.null&safety_gated=eq.false&order=start_date.desc`,
    20,
  );
  const now = Date.now();
  const upcoming = editions
    .filter(
      (e) =>
        new Date(stringField(e, 'end_date') ?? stringField(e, 'start_date') ?? 0).getTime() >= now,
    )
    .reverse();
  const next = upcoming[0] ?? null;
  const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');
  const dateLabel = (edition: Record<string, unknown>) =>
    stringField(edition, 'date_status') === 'projected'
      ? `Expected ${new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(stringField(edition, 'start_date')!))}`
      : `${day(stringField(edition, 'start_date'))} to ${day(stringField(edition, 'end_date') ?? stringField(edition, 'start_date'))}`;

  const meta: RouteMeta = {
    title: truncate(`${name}${place ? ` · ${place}` : ''}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      stringField(row, 'description') ??
        (next
          ? `${name} in ${place}: next edition ${dateLabel(next)}, with dates and programme listings.`
          : `${name} in ${place}: dates and programme.`),
      MAX_DESC,
    ),
    ogImage: DEFAULT_OG_IMAGE,
  };

  const items = editions
    .map((e) => {
      const title = stringField(e, 'title') ?? '';
      const eslug = stringField(e, 'slug');
      const n = numField(e, 'programme_size');
      return eslug
        ? `<li><a href="/events/${encodeURIComponent(eslug)}">${escape(title)}</a> — ${escape(
            dateLabel(e),
          )}${n ? ` (${n} events)` : ''}</li>`
        : '';
    })
    .join('');
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${place ? `<p>${escape(place)}</p>` : ''}
      ${stringField(row, 'description') ? `<p>${escape(stringField(row, 'description')!)}</p>` : ''}
      ${items ? `<h2>Editions</h2><ul>${items}</ul>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/festivals">All festivals</a></li>
        <li><a href="/pride">Pride</a></li>
        <li><a href="/events">Events</a></li>
      </ul>
    </nav>
  </main>`;

  // The brand recurs; each edition is an Event of its own page.
  const seriesLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'EventSeries',
    name,
    description: meta.description,
    url: `${SITE_ORIGIN}${pathname}`,
    location: place ? { '@type': 'Place', name: place } : undefined,
    subEvent: editions
      .filter((e) => stringField(e, 'slug'))
      .map((e) => ({
        '@type': 'Event',
        name: stringField(e, 'title'),
        startDate:
          stringField(e, 'date_status') === 'projected'
            ? undefined
            : eventDateField(e, 'start_date'),
        endDate:
          stringField(e, 'date_status') === 'projected' ? undefined : eventDateField(e, 'end_date'),
        url: `${SITE_ORIGIN}/events/${stringField(e, 'slug')}`,
      })),
  };

  return { meta, body, jsonLd: renderLd(prune(seriesLd)), indexable: true, ogType: 'website' };
}

// Marketplace makers (brands)

/**
 * A maker page with no brand behind it. Non-null on purpose — the middleware
 * hard-404s a NULL detail on a detail path, and this route must keep serving
 * the SPA so `MarketplaceBrand.tsx`'s "No maker here." dead end (with its "All
 * makers" escape hatch) still renders for humans. `indexable: false` is what a
 * crawler gets: measured on prod 2026-09-19, /marketplace/brands/12807-203758186
 * — a feed-ID artifact retired by `99100101143000` — answered 200 with the
 * generic SPA shell, the homepage `og:url` and the string `robots` appearing
 * ZERO times. That is a soft 404, which is worse for the index than a real one
 * because it looks alive.
 *
 * Same shape and same reason as gatedDetailResult(), a different reason for
 * getting there: nothing exists here, rather than something exists and is
 * hidden.
 */
function missingBrandResult(): DetailResult {
  return {
    meta: {
      title: `No maker here${TITLE_SUFFIX}`,
      description: 'This brand is not listed, or its page has been retired.',
      ogImage: safeOgImage(DEFAULT_OG_IMAGE),
    },
    body: '',
    jsonLd: '',
    indexable: false,
  };
}

/**
 * /marketplace/brands/:slug — the maker page.
 *
 * Reads through `get_marketplace_brand(p_slug)` rather than selecting
 * `marketplace_brands` directly, so this surface and the SPA resolve a maker
 * through ONE definition. That RPC deliberately has no status filter (admins
 * preview pending brands) and instead nulls `story` / empties `ownership_tags`
 * unless the row is approved, so the trust-gated fields cannot leak here by
 * this function forgetting a filter — which a direct table read would invite,
 * since `fetchRows` uses the service role and RLS filters nothing for it.
 * The function is `stable`, so PostgREST serves it over GET and `fetchRows`
 * works unchanged; `order` is `slug.asc` because the RPC returns no `id`
 * column and fetchRows' `id.asc` default would 400.
 *
 * `indexable` is NOT gated on `is_approved`. A pending brand is a real product
 * grouping that the SPA already renders and that this path already indexed
 * before head injection existed; noindexing that cohort would be a new policy,
 * not a fix for the measured defect.
 *
 * Retired brands need no branch of their own: `99100101143000` NULLed their
 * slug precisely so the lookup cannot match, so they arrive here as a miss.
 *
 * No BreadcrumbList. `breadcrumbJsonLd` keys on the FIRST path segment, which
 * is `marketplace` here, and its two-level shape cannot express
 * Marketplace > Makers > name. It returns '' for an unrecognised segment, which
 * its own docblock calls the deliberate answer; a two-level trail that skipped
 * Makers would disagree with the SPA's breadcrumb, so this stays absent rather
 * than wrong.
 */
async function brandDetail(env: Env, slug: string, pathname: string): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'rpc/get_marketplace_brand',
    'slug,display_name,story,website,logo_url,product_count,is_approved',
    `p_slug=${encodeURIComponent(slug)}`,
    1,
    'slug.asc',
  );
  const row = rows[0] ?? null;
  const name = row ? stringField(row, 'display_name') : undefined;

  // `get_marketplace_brand` resolves `marketplace_brand_slug_redirects` INTERNALLY
  // and returns the CANONICAL row, so a consolidated or renamed slug comes back
  // carrying a DIFFERENT `slug` than the one that was asked for. Rendering it here
  // would publish one brand at two URLs; returning null lets the middleware's
  // `resolveSlugRedirect` emit a real 301 instead, which is what the other eleven
  // detail kinds already do. The canonical slug is the whole signal and it costs no
  // extra query — the RPC already selected it.
  //
  // This is the ONLY case that falls through. A slug with no brand and no redirect
  // still reaches missingBrandResult() below, because that dead end is deliberate:
  // `MarketplaceBrand.tsx` renders "No maker here." with an "All makers" escape
  // hatch for humans, and `indexable: false` is what a crawler gets.
  //
  // Deliberately narrow on the other side too: a redirect whose target has since
  // lost its own slug arrives with `canonicalSlug` undefined and keeps today's
  // behaviour rather than becoming a hard 404. `99991790384358` refuses to create
  // such a row and asserts against it, so this is the safe direction for a shape
  // that should not exist.
  const canonicalSlug = row ? stringField(row, 'slug') : undefined;
  if (row && canonicalSlug && canonicalSlug !== slug) return null;

  if (!row || !name) return missingBrandResult();

  const story = stringField(row, 'story');
  const website = stringField(row, 'website');
  const logo = stringField(row, 'logo_url');
  const count = typeof row.product_count === 'number' ? row.product_count : 0;

  // Mirrors useDetailMeta in src/pages/MarketplaceBrand.tsx so the two surfaces
  // tell one story; the story is preferred for the description when there is
  // one, because "Products from X" says nothing a crawler can rank on.
  const meta: RouteMeta = {
    title: truncate(`${name} — Marketplace${TITLE_SUFFIX}`, MAX_TITLE),
    description: marketplaceBrandDescription(name, story, count),
    // The maker's own logo, not a product shot. safeOgImage rejects anything
    // that is not a usable absolute image URL, so a null logo falls through.
    ogImage: safeOgImage(logo ?? DEFAULT_OG_IMAGE),
  };

  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${count > 0 ? `<p>${count} ${count === 1 ? 'product' : 'products'} in the Queer Guide marketplace.</p>` : ''}
      ${story ? paragraphsHtml(story) : ''}
      ${website ? `<p><a href="${escape(website)}" rel="nofollow noopener">${escape(name)} website</a></p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/marketplace/brands">All makers</a></li>
        <li><a href="/marketplace">Marketplace</a></li>
      </ul>
    </nav>
  </main>`;

  const brandLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Brand',
    name,
    description: story || undefined,
    logo,
    // `sameAs`, not `url`: `url` is this page, the merchant's own site is a
    // different resource that happens to be about the same brand.
    sameAs: website ? [website] : undefined,
    url: `${SITE_ORIGIN}${pathname}`,
  };

  return { meta, body, jsonLd: renderLd(prune(brandLd)), indexable: true };
}

// Marketplace listings

/**
 * Indexable listing: SFW or suggestive, with a product image and a price. Adult
 * and explicit listings are left to the SPA (it already gates them: title-only
 * share cards, `isAdult` handling) and stay out of the index and the sitemap.
 * sitemap-marketplace.xml.ts and the /marketplace hub (hubLinks.ts) apply the
 * same three conditions as a PostgREST literal — keep all three in step.
 */

async function marketplaceListingDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  // Same visibility rule as usePageFetchers' LISTING_VISIBLE (status NULL or
  // active), plus duplicate_of_id: fetchRows uses the service role, so RLS
  // filters nothing here. A miss returns null — the middleware then tries
  // marketplace_slug_redirects and otherwise hard-404s, where the edge used to
  // serve every /marketplace/:slug (live or not) at 200 with the homepage title.
  const rows = await fetchRows(
    env,
    'marketplace_listings',
    'id,title,slug,description,images,brand,business_name,price,currency,in_stock,availability,category,department,content_rating,updated_at',
    `slug=eq.${encodeURIComponent(slug)}&or=(status.is.null,status.eq.active)&duplicate_of_id=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return null;

  const title = stringField(row, 'title') ?? slug;
  const description = stringField(row, 'description') ?? '';
  const brand = stringField(row, 'brand') ?? stringField(row, 'business_name');
  const images = (arrayField(row, 'images') ?? []).filter(
    (x): x is string => typeof x === 'string',
  );
  const price = numField(row, 'price');
  const currency = stringField(row, 'currency')?.toUpperCase();
  const indexable = listingIndexable(row);
  const departmentLink = marketplaceDepartmentLink(stringField(row, 'department'));
  const adult =
    !indexable &&
    !(INDEXABLE_LISTING_RATINGS as readonly string[]).includes(
      stringField(row, 'content_rating') ?? '',
    );

  const meta: RouteMeta = {
    title: truncate(`${title}${TITLE_SUFFIX}`, MAX_TITLE),
    description: truncate(
      description
        ? descriptionSummary(description)
        : `${title}${brand ? ` by ${brand}` : ''} in the Queer Guide marketplace.`,
      MAX_DESC,
    ),
    // No product photo in a link preview for adult/explicit listings — the
    // same rule as the SPA's title-only share card.
    ogImage: safeOgImage(!adult && images[0] ? images[0] : DEFAULT_OG_IMAGE),
  };

  const stock =
    row.in_stock === true
      ? 'In stock'
      : row.in_stock === false
        ? 'Out of stock'
        : stringField(row, 'availability') === 'out_of_stock'
          ? 'Out of stock'
          : stringField(row, 'availability') === 'preorder'
            ? 'Pre-order'
            : stringField(row, 'availability') === 'backorder'
              ? 'Backorder'
              : null;
  const priceText = price !== undefined && currency ? `${currency} ${price.toFixed(2)}` : null;

  const body = adult
    ? ''
    : `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(title)}</h1>
      ${brand ? `<p>By ${escape(brand)}</p>` : ''}
      ${
        priceText || stock
          ? `<p>${[priceText, stock]
              .filter(Boolean)
              .map((t) => escape(String(t)))
              .join(' · ')}</p>`
          : ''
      }
      ${description ? paragraphsHtml(description) : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/marketplace">Marketplace</a></li>
        <li><a href="/marketplace/brands">All makers</a></li>
        <li><a href="/marketplace/categories">Categories</a></li>
        ${departmentLink ? `<li><a href="${escape(departmentLink.href)}">${escape(departmentLink.label)}</a></li>` : ''}
      </ul>
    </nav>
  </main>`;

  const productLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: title,
    // The listing id. The SPA skips its own Product block when this edge
    // block is present (useMeta), so sku must live here or it is lost.
    sku: stringField(row, 'id'),
    description: description ? descriptionSummary(description) : undefined,
    image: images.length ? images.slice(0, 5) : undefined,
    brand: brand ? { '@type': 'Brand', name: brand } : undefined,
    category: stringField(row, 'category'),
    url: `${SITE_ORIGIN}${pathname}`,
    offers:
      price !== undefined && currency
        ? {
            '@type': 'Offer',
            price,
            priceCurrency: currency,
            availability:
              stock === 'Out of stock'
                ? 'https://schema.org/OutOfStock'
                : stock === 'Pre-order'
                  ? 'https://schema.org/PreOrder'
                  : stock === 'Backorder'
                    ? 'https://schema.org/BackOrder'
                    : 'https://schema.org/InStock',
            url: `${SITE_ORIGIN}${pathname}`,
          }
        : undefined,
  };

  return {
    meta,
    body,
    jsonLd: indexable ? renderLd(prune(productLd)) : '',
    indexable,
    ogType: 'product',
  };
}

// Organizations

/**
 * /organizations/:slug had no crawler head: every one of ~108k pages served
 * the homepage title at 200, and the /organizations hub linked bots to them.
 *
 * 104,578 of them are VENUE identities (`primary_venue_id`), minted by the
 * Business Spine backfill above each venue; their content lives on the venue
 * page, so they are noindex here and the venue stays the one indexed page.
 * The rest are parties in their own right and get an Organization document,
 * indexable when they carry real text.
 */
const ORG_MIN_TEXT = 150;
async function organizationDetail(
  env: Env,
  slug: string,
  pathname: string,
): Promise<DetailResult | null> {
  const rows = await fetchRows(
    env,
    'organizations',
    'name,slug,description,editorial_long,editorial_hook,logo_url,cover_image_url,images,social,website,roles,primary_venue_id,address,city_id,state,postal_code,latitude,longitude,founded_at,safety_gated,updated_at',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.active&duplicate_of_id=is.null`,
    1,
  );
  const row = rows[0] ?? null;
  if (!row) return (await isGatedEntity(env, 'organization', slug)) ? gatedDetailResult() : null;
  if (row.safety_gated === true) return gatedDetailResult();

  const name = stringField(row, 'name') ?? slug;
  const text = stringField(row, 'editorial_long') ?? stringField(row, 'description') ?? '';
  const hook = stringField(row, 'editorial_hook');
  const website = httpUrl(stringField(row, 'website'));
  const venueIdentity = row.primary_venue_id != null;
  const indexable = !venueIdentity && collapseWs(stripHtml(text)).length >= ORG_MIN_TEXT;

  // Shared with the app, so rendering the page changes none of this.
  const built = organizationMeta({ ...row, name } as OrganizationMetaSource, pathname);
  const meta: RouteMeta = {
    title: built.title,
    description: built.description,
    ogImage: safeOgImage(built.ogImage ?? DEFAULT_OG_IMAGE),
  };

  const body = indexable
    ? `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(name)}</h1>
      ${hook ? `<p><em>${escape(hook)}</em></p>` : ''}
      ${paragraphsHtml(text)}
      ${website ? `<p><a href="${escape(website)}" rel="nofollow noopener">${escape(name)} website</a></p>` : ''}
    </article>
    <nav aria-label="Site sections">
      <ul>
        <li><a href="/organizations">All organizations</a></li>
        <li><a href="/venues">Venues</a></li>
      </ul>
    </nav>
  </main>`
    : '';

  return { meta, body, jsonLd: indexable ? renderLd(built.jsonLd) : '', indexable };
}

// Dispatch

async function tourDetail(
  env: Env,
  id: string,
  pathname: string,
  locale?: string | null,
): Promise<DetailResult | null> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const row = await fetchOne(env, 'tour_departures', 'id', id, '*');
  if (!row || row.published !== true) return null;
  const eventId = stringField(row, 'event_id');
  if (eventId) {
    const event = await fetchOne(
      env,
      'events',
      'id',
      eventId,
      'review_status,status,duplicate_of_id,safety_gated',
    );
    // fetchRows never returns a non-public event.
    if (!event) return null;
    if (event.safety_gated === true) return gatedDetailResult();
    if (
      !['approved', 'auto'].includes(String(event.review_status)) ||
      event.duplicate_of_id ||
      event.status === 'cancelled'
    )
      return null;
  }
  const translation = descriptionTranslation(row, locale);
  const titleMap = row.title_i18n as Record<string, string> | null;
  const title = titleMap?.[(locale || 'en').split('-')[0]] || stringField(row, 'title') || 'Trip';
  const description =
    translation.text || stringField(row, 'description') || stringField(row, 'summary') || '';
  const source = httpUrl(stringField(row, 'source_url') ?? undefined);
  return {
    meta: {
      title: truncate(`${title}${TITLE_SUFFIX}`, MAX_TITLE),
      description: truncate(collapseWs(description), MAX_DESC),
      ogImage: safeOgImage(stringField(row, 'image_url') || DEFAULT_OG_IMAGE),
    },
    body: `<main data-prerendered="bot-ua"><article><h1>${escape(title)}</h1>${paragraphsHtml(description)}${source ? `<p><a href="${escape(source)}" rel="nofollow noopener">${escape(stringField(row, 'source_name') || 'Operator')}</a></p>` : ''}</article>${row.tour_type === 'retreat' ? '<a href="/events/retreats">Retreats</a>' : '<a href="/events/tours">Tours</a>'}</main>`,
    jsonLd: renderLd({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description,
      url: `${SITE_ORIGIN}${pathname}`,
    }),
    indexable: true,
    translatedLocales: translation.locales,
  };
}

// `marketplace/brands` is the one TWO-segment kind. The group is a literal
// alternation, so a slash inside it is fine — the slug group still matches one
// segment, and `/marketplace/brands` itself (no slug) cannot match because that
// group requires at least one character.
const DETAIL_ROUTE_RE =
  /^\/(venues?|events?|news|podcasts|personalities|personality|city|country|hotels?|villages?|tags?|history|guides|festivals|days|events\/tours|events\/retreats|marketplace\/brands|marketplace|organizations|spots|place)\/([^/?#]+)\/?$/;
// `podcasts` is LITERAL, deliberately not `podcasts?`. An optional `s` would
// silently mint a second `/podcast/:slug` URL space that nothing links to and
// nothing canonicalises.

// Static SPA sub-routes that share a segment with detail routes
// (/venues/guides, /news/all, /city/compare, …). These are never entity slugs
// — treating one as an entity slug made the middleware return a hard 404 for
// the whole page before React ever ran. /news/all (the "Open archive" CTA),
// /news/me and /venues/guides were all dead in production that way.
//
// Keyed BY NAMESPACE, deliberately. This was a FLAT set, so a slug reserved
// for one route was reserved under every detail kind: `/news/all` is a real
// page, and reserving `all` globally made `/tags/all`, `/city/all`,
// `/venues/all` and `/personalities/all` answer 200 at URLs with no row —
// four soft-404s to protect one page. Measured on prod 2026-10-10 with a
// Googlebot UA: /tags/all 200 for a DEPRECATED tag, while /tags/us (an
// equally deprecated tag that happened not to be reserved) correctly 404'd.
// The flat set also carried three entries no route ever needed — `share`,
// `marketplace` and `milestones` all resolve under a first segment that is
// not a detail kind at all (/marketplace/share, /admin/personalities/
// milestones), so they only ever widened the hole.
//
// Every entry must correspond to a real static route in src/routes.tsx under
// THAT first segment. `reservedDetailSlugs.test.ts` resolves the route table's
// JSX nesting and checks both directions: a listed route must not be a detail
// path, and the same slug under a namespace that does not own it must be.
const RESERVED_DETAIL_SLUGS: Record<string, ReadonlySet<string>> = {
  venues: new Set([
    'events',
    'groups',
    'guides',
    'hotels',
    'leaderboard',
    'marketplace',
    'news',
    'passport',
    'resources',
    'travel',
  ]),
  events: new Set(['guides', 'cruises', 'tours', 'retreats']),
  news: new Set(['all', 'me']),
  // /city/compare — the two-city comparison tool, not a city slug.
  city: new Set(['compare']),
  // /tags/interactions (drug interaction chart) and /tags/sti-guide. The SPA
  // routes also reserve the names so no tag can ever claim them.
  tags: new Set(['interactions', 'sti-guide', 'health', 'sex-relationships', 'rights-by-country']),
  // /marketplace/:slug is a listing; these are its static siblings.
  marketplace: new Set(['share', 'missions', 'categories', 'guides', 'brands']),
};

// `tag/:slug` and `personality/:slug` are SlugAliasRedirect routes onto the
// plural namespace, so they must inherit its reservations — otherwise
// /tag/interactions hard-404s at the edge before the redirect can run.
// The singular forms with no SPA route at all (`venue`, `event`, `hotel`,
// `village`) are deliberately absent: a hard 404 there is honest.
const DETAIL_KIND_ALIASES: Record<string, string> = {
  tag: 'tags',
  personality: 'personalities',
};

function matchDetailPath(pathname: string): RegExpMatchArray | null {
  const m = pathname.match(DETAIL_ROUTE_RE);
  if (!m) return null;
  const kindRaw = m[1].toLowerCase();
  const kind = DETAIL_KIND_ALIASES[kindRaw] ?? kindRaw;
  if (RESERVED_DETAIL_SLUGS[kind]?.has(decodeURIComponent(m[2]).toLowerCase())) return null;
  return m;
}

/**
 * True if the URL matches a detail-route pattern (regardless of whether the
 * row actually exists). The middleware uses this to decide whether a missing
 * detail row should produce a 404 vs. fall through to the SPA.
 */
export function isDetailPath(pathname: string): boolean {
  return matchDetailPath(pathname) !== null;
}

// Merged/renamed-entity slug redirects, one row per `kindRaw` match. Each
// entity's merge core (or, for guides, the rename flow) leaves the old slug in
// `<redirectTable>` (old_slug → <redirectIdColumn>); this drives the generic
// lookup below. Organizations aren't here: they have an edge detail route
// since 2026-11-22 but no `organization_slug_redirects` table, so a merged or
// renamed org slug hard-404s rather than redirecting.
//
// `marketplace/brands` was excluded here on the reasoning that "there is no
// `marketplace_brand_slug_redirects` table ... a redirect table would have to come
// first". That table was created by `99991790101222` and `get_marketplace_brand()`
// has resolved through it ever since — but it held ZERO rows and nothing ever wrote
// it, and this comment kept the reader from noticing. The same shape as the tags
// note below, for the same cost: measured on prod 2026-09-25,
// /marketplace/brands/svakom-europe-bv and
// /marketplace/brands/1979-sas-teil-der-marc-dorcel-group answered 200 with "No
// maker here" while SVAKOM (50 listings) and DORCEL (9) were published at /svakom
// and /dorcel. `99991790384358` backfills the 21 resolvable dead slugs and adds the
// rename trigger; brandDetail now returns null when the RPC hands back a different
// canonical slug, which is what lets this lookup be reached at all.
//
// No `entityFilter`: a brand page renders whatever its `publication_status`, since
// `get_marketplace_brand` has no status filter by design (admins preview pending
// brands), so filtering to `published` would refuse a legitimate redirect to a
// draft maker. The protection is `resolveSlugRedirect`'s own `!newSlug` guard — a
// retired brand has a NULL slug, so it yields no 301 and the dead end stands.
//
// Tags used to be excluded here, on the reasoning that "their public routes are
// topic/category pages, not a single /tags/:slug detail page, so the redirect
// target isn't a simple slug swap". That stopped being true when TagDetail.tsx
// lifted /tags/:slug out of the index page into a real detail route, and the
// stale comment is why 144 merged tags stayed soft-404s for months: the
// mechanism that fixes them was sitting right here, already built, with a note
// on it saying it did not apply. tag_slug_redirects is old_slug → tag_id, which
// is exactly the shape this lookup wants.
const SLUG_REDIRECT_KINDS: Array<{
  test: (kindRaw: string) => boolean;
  redirectTable: string;
  redirectIdColumn: string;
  entityTable: string;
  routePrefix: string;
  /** Extra PostgREST filter on the CANONICAL row lookup. See the tags entry. */
  entityFilter?: string;
}> = [
  {
    // Renamed organisations (incl. the spots P3 slug-collision rename).
    test: (k) => k === 'organizations' || k === 'spots',
    redirectTable: 'org_slug_redirects',
    redirectIdColumn: 'organization_id',
    entityTable: 'organizations',
    routePrefix: '/organizations',
    entityFilter: 'status=eq.active&duplicate_of_id=is.null',
  },
  {
    // A shadow organisation folded into its venue (spots P2) left its slug in
    // venue_slug_redirects. Without this entry /organizations/<folded-slug> hard-404'd at
    // the edge before the SPA's own fallback could run (measured on prod 2026-11-30).
    test: (k) => k.startsWith('venue') || k === 'organizations' || k === 'spots',
    redirectTable: 'venue_slug_redirects',
    redirectIdColumn: 'venue_id',
    entityTable: 'venues',
    routePrefix: '/venues',
  },
  {
    test: (k) => k.startsWith('event'),
    redirectTable: 'event_slug_redirects',
    redirectIdColumn: 'event_id',
    entityTable: 'events',
    routePrefix: '/events',
  },
  {
    test: (k) => k.startsWith('personalit'),
    redirectTable: 'personality_slug_redirects',
    redirectIdColumn: 'personality_id',
    entityTable: 'personalities',
    routePrefix: '/personalities',
  },
  {
    test: (k) => k === 'country',
    redirectTable: 'country_slug_redirects',
    redirectIdColumn: 'country_id',
    entityTable: 'countries',
    routePrefix: '/country',
  },
  {
    // Cities were the ONE entity with no redirect table, so this list had no
    // city entry and `resolveSlugRedirect` could never answer for one --
    // which made cityDetail's own "'merged' is left to resolveSlugRedirect"
    // comment false. Measured on prod with a Googlebot UA (2026-09-23),
    // against a nonsense-slug control that correctly 404s: /city/antwerpen,
    // /city/bruessel and /city/city-of-rochester each returned HTTP 200 with a
    // canonical pointing at THEMSELVES, beside the survivors /city/antwerp,
    // /city/brussels and /city/rochester-us-6e3dn. 71 rows were in that state.
    test: (k) => k === 'city',
    redirectTable: 'city_slug_redirects',
    redirectIdColumn: 'city_id',
    entityTable: 'cities',
    routePrefix: '/city',
    // Same reasoning as the tags entry below: a redirect whose target is
    // itself merged is a 301 into a retired slug, which is worse for a crawler
    // than the 404 it replaces. The trigger repoints chains at merge time;
    // this is the belt to that braces.
    entityFilter: 'duplicate_of_id=is.null',
  },
  {
    test: (k) => k.startsWith('hotel'),
    redirectTable: 'hotel_slug_redirects',
    redirectIdColumn: 'hotel_id',
    entityTable: 'hotels',
    routePrefix: '/hotels',
  },
  {
    test: (k) => k.startsWith('village'),
    redirectTable: 'village_slug_redirects',
    redirectIdColumn: 'village_id',
    entityTable: 'queer_villages',
    routePrefix: '/villages',
  },
  {
    test: (k) => k === 'news',
    redirectTable: 'news_slug_redirects',
    redirectIdColumn: 'article_id',
    entityTable: 'news_articles',
    routePrefix: '/news',
  },
  {
    test: (k) => k === 'history',
    redirectTable: 'milestone_slug_redirects',
    redirectIdColumn: 'milestone_id',
    entityTable: 'milestones',
    routePrefix: '/history',
  },
  {
    test: (k) => k === 'guides',
    redirectTable: 'guide_slug_redirects',
    redirectIdColumn: 'guide_id',
    entityTable: 'guides',
    routePrefix: '/guides',
  },
  {
    test: (k) => k.startsWith('tag'),
    redirectTable: 'tag_slug_redirects',
    redirectIdColumn: 'tag_id',
    entityTable: 'unified_tags',
    routePrefix: '/tags',
    // status=eq.active is load-bearing, not belt-and-braces. Measured on prod
    // 2026-08-16: 57 of the 195 tag_slug_redirects rows point at a tag that is
    // itself deprecated (the diacritic-repair cohort — `alex-j-rgen` →
    // `alex-jurgen`, now retired). Without this filter each of those becomes a
    // 301 into a hard 404, which is worse for a crawler than the 404 it
    // replaces. With it, resolveSlugRedirect returns null and the middleware
    // falls through to the 404 — the right answer for a retired concept.
    // resolve_tag_slug() in Postgres joins `status = 'active'` for the same
    // reason; this keeps the two resolvers telling one story.
    entityFilter: 'status=eq.active',
  },
  {
    // Festival brands merged into another (festivals.merged_into_id); the
    // trigger festival_merge_slug_redirect keeps this table in step.
    test: (k) => k === 'festivals',
    redirectTable: 'festival_slug_redirects',
    redirectIdColumn: 'festival_id',
    entityTable: 'festivals',
    routePrefix: '/festivals',
    entityFilter: 'listed=eq.true',
  },
  {
    test: (k) => k === 'marketplace',
    redirectTable: 'marketplace_slug_redirects',
    redirectIdColumn: 'listing_id',
    entityTable: 'marketplace_listings',
    routePrefix: '/marketplace',
    entityFilter: 'or=(status.is.null,status.eq.active)&duplicate_of_id=is.null',
  },
  {
    // The one TWO-segment kind, so this tests for equality rather than a prefix —
    // `kindRaw` is literally `marketplace/brands` (see the dispatch below).
    test: (k) => k === 'marketplace/brands',
    redirectTable: 'marketplace_brand_slug_redirects',
    redirectIdColumn: 'brand_id',
    entityTable: 'marketplace_brands',
    routePrefix: '/marketplace/brands',
    // No entityFilter — see the note above this list.
  },
];

/** Column on each entity table that points a merged row at its survivor. */
const MERGE_POINTER: Record<string, string> = {
  organizations: 'duplicate_of_id',
  venues: 'duplicate_of_id',
  events: 'duplicate_of_id',
  personalities: 'duplicate_of_id',
  countries: 'duplicate_of_id',
  cities: 'duplicate_of_id',
  hotels: 'duplicate_of_id',
  queer_villages: 'duplicate_of_id',
  news_articles: 'duplicate_of_id',
  milestones: 'duplicate_of_id',
  marketplace_listings: 'duplicate_of_id',
  unified_tags: 'merged_into_id',
  festivals: 'merged_into_id',
};

/**
 * Merged/renamed-entity redirect. A dropped or renamed row leaves its old slug
 * in a `<type>_slug_redirects` table (old_slug → canonical id). When a detail
 * route's row is missing, check for a redirect and return the CURRENT detail
 * path so the middleware can emit a real 301 (keeps SEO link equity). Returns
 * the de-localised target path, or null if no redirect exists.
 */
/** Exact public directory target, without reading name, contact, coordinates,
 * or any other hidden fields. Non-indexable but legitimately public rows retain
 * their existing direct routes. Existing archive/closure and RLS gates apply. */
async function publicDirectoryTarget(
  env: Env,
  table: 'venues' | 'organizations',
  slug: string,
): Promise<boolean> {
  const filter =
    table === 'venues'
      ? 'duplicate_of_id=is.null&review_status=neq.archived&safety_gated=eq.false'
      : 'duplicate_of_id=is.null&status=eq.active&safety_gated=eq.false';
  const rows = await fetchRows(
    env,
    table,
    table === 'venues' ? 'slug,closure_status,closed_at' : 'slug',
    `slug=eq.${encodeURIComponent(slug)}&${filter}`,
    1,
  );
  const row = rows[0];
  return (
    !!row &&
    stringField(row, 'slug') === slug &&
    (table !== 'venues' ||
      !isAdminOnlyClosedVenue(row as { closure_status?: string; closed_at?: string }))
  );
}

export async function isPublicDirectoryRedirectTarget(
  env: Env,
  pathname: string,
): Promise<boolean> {
  const m = matchDetailPath(pathname);
  if (!m) return false;
  const table = m[1].startsWith('venue')
    ? 'venues'
    : m[1] === 'organizations'
      ? 'organizations'
      : null;
  return table ? publicDirectoryTarget(env, table, decodeURIComponent(m[2])) : false;
}

export async function resolveSlugRedirect(env: Env, pathname: string): Promise<string | null> {
  if (!env.SUPABASE_URL || (!env.SUPABASE_ANON_KEY && !env.SUPABASE_SERVICE_ROLE_KEY)) {
    return null;
  }
  const m = matchDetailPath(pathname);
  if (!m) return null;
  const [, kindRaw, rawSlug] = m;
  const slug = decodeURIComponent(rawSlug);
  // Several tables can answer one prefix (an organisation slug may be a rename OR a fold),
  // so try each matching kind in list order. /spots/:slug answers with a /spots path.
  for (const kind of SLUG_REDIRECT_KINDS.filter((k) => k.test(kindRaw))) {
    const target = await resolveViaKind(env, kind, slug);
    if (target) return kindRaw === 'spots' ? target.replace(/^\/[^/]+/, '/spots') : target;
  }
  if (kindRaw.startsWith('venue') || kindRaw === 'spots') {
    try {
      const [redirect] = await fetchRows(
        env,
        'venue_reclassification_redirects',
        'target_kind,target_slug',
        `old_slug=eq.${encodeURIComponent(slug)}`,
        1,
        'old_slug.asc',
        true,
      );
      const kind = stringField(redirect ?? {}, 'target_kind');
      const targetSlug = stringField(redirect ?? {}, 'target_slug');
      if (targetSlug && kind === 'place') return `/place/${encodeURIComponent(targetSlug)}`;
      if (targetSlug && (kind === 'organizations' || kind === 'festivals')) {
        if (kind === 'organizations' && !(await publicDirectoryTarget(env, kind, targetSlug)))
          return null;
        return `/${kind}/${encodeURIComponent(targetSlug)}`;
      }
    } catch (error) {
      if (error instanceof DirectoryUnavailable) throw error;
      return null;
    }
  }
  return null;
}

async function resolveViaKind(
  env: Env,
  kind: (typeof SLUG_REDIRECT_KINDS)[number],
  slug: string,
): Promise<string | null> {
  try {
    const redirectRows = await fetchRows(
      env,
      kind.redirectTable,
      kind.redirectIdColumn,
      `old_slug=eq.${encodeURIComponent(slug)}`,
      1,
      // ORDER BY old_slug, not fetchRows' `id.asc` default. Eleven of the twelve
      // `<type>_slug_redirects` tables are keyed on old_slug and have NO `id`
      // column at all — PostgREST answers `order=id.asc` on them with a 400, so
      // fetchRows returned [] and every merged venue, event, personality, hotel,
      // village, country, news article, milestone, guide, org and marketplace
      // listing hard-404'd instead of 301-ing.
      //
      // tag_slug_redirects is the ONE table that happens to carry an `id`, which
      // is why tags redirected correctly and hid this for everything else: the
      // mechanism looked healthy because the entity someone last tested worked.
      // Measured on prod 2027-06-02 — /tags/sluts -> /tags/slut (301), while
      // /venues/berghain-7 and /events/gayhane both returned a hard 404 with no
      // Location header.
      'old_slug.asc',
      isDirectoryTable(kind.entityTable),
    );
    let canonicalId = stringField(redirectRows[0] ?? {}, kind.redirectIdColumn);
    if (!canonicalId) return null;
    // A merge core writes `drop_slug -> keep` but leaves older redirects that
    // already pointed at `drop` where they were, so a slug merged twice answered
    // with a 301 to a retired slug and then a second 301 (measured on prod
    // 2026-12-18: 619 venue and 234 event redirects; /venues/hanlan-s-point-beach-3
    // -> -2 -> hanlan-s-point-beach). Following the merge pointer here gives one
    // 301 to the live row. The rows are left alone on purpose: unmerge restores
    // only the redirect its own audit recorded, so rewriting them would make an
    // unmerge leave old slugs pointing at the wrong row.
    const mergeColumn = MERGE_POINTER[kind.entityTable];
    for (let hop = 0; mergeColumn && hop < 5; hop++) {
      const rows = isDirectoryTable(kind.entityTable)
        ? await fetchDirectoryMergePointer(env, kind.entityTable, canonicalId)
        : await fetchRows(env, kind.entityTable, mergeColumn, `id=eq.${canonicalId}`, 1);
      const next = stringField(rows[0] ?? {}, mergeColumn);
      if (!next || next === canonicalId) break;
      canonicalId = next;
    }
    // Resolve the target through `<redirectIdColumn>` rather than trusting a
    // `new_slug` column: prod has a redirect row whose new_slug still reads
    // `munchen` while the tag it points at was since renamed to `munich`. The
    // id is the durable pointer, the denormalized slug is not.
    const venue = kind.entityTable === 'venues';
    const directoryFilter = venue
      ? '&duplicate_of_id=is.null&review_status=neq.archived&safety_gated=eq.false'
      : kind.entityTable === 'organizations'
        ? '&safety_gated=eq.false'
        : '';
    const canonicalRows = await fetchRows(
      env,
      kind.entityTable,
      venue ? 'slug,closure_status,closed_at' : 'slug',
      `id=eq.${canonicalId}${kind.entityFilter ? `&${kind.entityFilter}` : ''}${directoryFilter}`,
      1,
    );
    const target = canonicalRows[0];
    const newSlug = stringField(target ?? {}, 'slug');
    if (!newSlug || newSlug === slug) return null;
    if (venue && isAdminOnlyClosedVenue(target as { closure_status?: string; closed_at?: string }))
      return null;
    return `${kind.routePrefix}/${newSlug}`;
  } catch (error) {
    if (error instanceof DirectoryUnavailable) throw error;
    return null;
  }
}

/** /spots/:slug: the venue page when the slug is a venue, else the organisation page. Each is
 *  rendered for its own canonical path, so meta, JSON-LD and canonical all name that URL. */
async function spotDetail(env: Env, slug: string, rawSlug: string): Promise<DetailResult | null> {
  // With the spots switch on, /spots/:slug is the canonical URL itself.
  const own = spotsCanonical(env) ? `/spots/${rawSlug}` : null;
  for (const [render, path] of [
    [venueDetail, `/venues/${rawSlug}`],
    [organizationDetail, `/organizations/${rawSlug}`],
  ] as const) {
    const r = await render(env, slug, own ?? path);
    if (r) return own ? r : { ...r, canonicalPath: path };
  }
  return null;
}

export async function resolveDetailRoute(
  env: Env,
  pathname: string,
  locale?: string | null,
): Promise<DetailResult | null> {
  if (!env.SUPABASE_URL || (!env.SUPABASE_ANON_KEY && !env.SUPABASE_SERVICE_ROLE_KEY)) {
    const match = matchDetailPath(pathname);
    if (
      match &&
      (match[1].startsWith('venue') || match[1] === 'organizations' || match[1] === 'spots')
    )
      throw new DirectoryUnavailable();
    return null;
  }
  if (HELP_COUNTRY_RE.test(pathname)) {
    try {
      return await helpCountryDetail(env, pathname);
    } catch {
      return null;
    }
  }
  const m = matchDetailPath(pathname);
  if (!m) return null;
  const [, kindRaw, rawSlug] = m;
  const slug = decodeURIComponent(rawSlug);
  try {
    if (kindRaw.startsWith('venue')) return await venueDetail(env, slug, pathname);
    if (kindRaw === 'events/tours' || kindRaw === 'events/retreats')
      return await tourDetail(env, slug, pathname, locale);
    if (kindRaw.startsWith('event')) return await eventDetail(env, slug, pathname);
    if (kindRaw === 'news') return await newsDetail(env, slug, pathname);
    if (kindRaw === 'podcasts') return await podcastShowDetail(env, slug, pathname);
    if (kindRaw.startsWith('personalit')) return await personalityDetail(env, slug, pathname);
    if (kindRaw === 'city') return await cityDetail(env, slug, pathname, locale);
    if (kindRaw === 'country') return await countryDetail(env, slug, pathname, locale);
    if (kindRaw.startsWith('hotel')) return await hotelDetail(env, slug, pathname);
    if (kindRaw.startsWith('village')) return await villageDetail(env, slug, pathname, locale);
    if (kindRaw === 'place') return await placeDetail(env, slug, pathname);
    if (kindRaw.startsWith('tag')) return await tagDetail(env, slug, pathname);
    if (kindRaw === 'history') return await milestoneDetail(env, slug, pathname);
    if (kindRaw === 'guides') return await guideDetail(env, slug, pathname);
    if (kindRaw === 'festivals') return await festivalDetail(env, slug, pathname);
    if (kindRaw === 'days') return await observanceDetail(env, slug, pathname);
    if (kindRaw === 'marketplace/brands') return await brandDetail(env, slug, pathname);
    if (kindRaw === 'marketplace') return await marketplaceListingDetail(env, slug, pathname);
    if (kindRaw === 'organizations') return await organizationDetail(env, slug, pathname);
    if (kindRaw === 'spots') return await spotDetail(env, slug, rawSlug);
  } catch (error) {
    if (error instanceof DirectoryUnavailable) throw error;
    return null;
  }
  return null;
}

function prune<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    if (typeof v === 'object' && !Array.isArray(v)) {
      const nested = prune(v as Record<string, unknown>);
      if (Object.keys(nested).length > 0) out[k] = nested;
    } else {
      out[k] = v;
    }
  }
  return out as T;
}
