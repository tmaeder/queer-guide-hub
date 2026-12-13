# SEO

How queer.guide ships SEO-correct HTML to crawlers from a SPA. Read this before adding routes, changing the rendering path, or touching anything under `functions/_lib/`.

## Architecture

The SPA (`src/`) renders client-side and ships an empty `<div id="root"></div>` to the browser. A Cloudflare Pages Function (`functions/_middleware.ts`) sits in front of every HTML response and rewrites the head + body before the browser sees it.

```
crawler / browser
       │
       ▼
Cloudflare Pages
       │
       ├─ /api/*, static assets ─────────────────► passthrough
       │
       └─ HTML routes ─► functions/_middleware.ts
                                │
                                ├─ resolveDetailRoute(env, path)  [Phase 3]
                                │     └─ Supabase REST → row
                                │
                                ├─ resolveMeta(path)               [Phase 1]
                                │     └─ static route table (functions/_lib/routeMeta.ts)
                                │
                                └─ HTMLRewriter
                                      ├─ <title>, <meta description>
                                      ├─ append canonical, OG/Twitter, JSON-LD
                                      └─ if indexable: replace #root children
                                                       (functions/_lib/routeBody.ts
                                                        or detail.body)
```

All visitors receive equivalent public HTML before JavaScript. This includes unidentified crawlers such as Brave Search. React's `createRoot()` replaces fallback content on mount, preserving the interactive interface.

## Where to make changes

| You want to… | Edit |
|---|---|
| Change the title/description for `/foo` | `functions/_lib/routeMeta.ts` (`STATIC_ROUTE_META`) |
| Change the body content shown to crawlers for `/foo` | `functions/_lib/routeBody.ts` (`STATIC_ROUTE_BODY`) |
| Mark a path as `noindex,nofollow` | `functions/_lib/routeMeta.ts` (`isIndexable()`) |
| Change which detail tables/columns we read | `functions/_lib/detail.ts` |
| Change the JSON-LD shape for a detail type | `functions/_lib/detail.ts` (per-type builder) |
| Add a new sitemap | `functions/sitemap-*.xml.ts` + register in `functions/sitemap.xml.ts` |
| Change the homepage Organization / WebSite schema | `functions/_lib/jsonLd.ts` |

## Adding a new public route

1. Add the route to the SPA (under `src/`) as usual.
2. Add an entry to `STATIC_ROUTE_META` in `functions/_lib/routeMeta.ts`. Keep title ≤ 60 chars, description ≤ 155 chars.
3. Optionally add an entry to `STATIC_ROUTE_BODY` in `functions/_lib/routeBody.ts` with an `h1`, 2–3 paragraphs, and internal links. If you skip this, the route falls back to a generic template.
4. Add the route to the `ROUTES` array in `scripts/seo-check.mjs` so CI verifies it.
5. If the route is part of a new content type (not just a marketing page), also add a sub-sitemap under `functions/sitemap-<type>.xml.ts` and register it in `functions/sitemap.xml.ts`.

## Detail pages

Detail routes follow the pattern `/<type>/:slug`. Supported types and their tables:

| Pattern | Table | Schema.org @type |
|---|---|---|
| `/venues/:slug` | `venues` | `LocalBusiness` / `BarOrPub` / `CafeOrCoffeeShop` / `NightClub` / `Restaurant` / `LodgingBusiness` / `Store` (mapped from `venue_subtype`) |
| `/events/:slug` | `events` | `Event` |
| `/news/:slug` | `news_articles` | `NewsArticle` |
| `/personalities/:slug` | `personalities` | `Person` |
| `/city/:slug` | `cities` | `Place` + `ItemList` of top venues |
| `/country/:slug` | `countries` | `Country` |
| `/hotels/:slug` | `hotels` | `LodgingBusiness` |
| `/villages/:slug` | `queer_villages` | `TouristDestination` |
| `/tags/:slug` | `unified_tags` | `DefinedTerm` |
| `/history/:slug` | `milestones` | `Event` |
| `/guides/:slug` | `guides` | `Article` |
| `/podcasts/:slug` | `news_sources` | `PodcastSeries` |
| `/marketplace/brands/:slug` | `marketplace_brands` | `Brand` |
| `/marketplace/:slug` | `marketplace_listings` | `Product` + `Offer` — indexable only when SFW/suggestive with an image and a price (`listingIndexable`) |
| `/organizations/:slug` | `organizations` | `Organization` — venue-identity orgs (`primary_venue_id`) are noindex; the venue page is canonical |

Routes with no resolver yet (`/place`, `/groups`, `/news/story`, `/competitions/types`) are noindexed in `isIndexable`, so they cannot serve the homepage title as an indexable page.

## Hub crawl links

Measured on production 2026-09-10: of the ~65 `href`s Googlebot received on `/venues`, **57 were `/assets/*` bundles** and five were site nav. **Zero pointed at a venue.** The same held for `/cities`, `/tags`, `/personalities`, `/events` and `/hotels` — so every one of the 61,718 URLs the sitemaps publish was sitemap-only: no internal link equity, no crawl path, and a dependency on Google's render budget at 60k scale. That is the classic *Discovered – currently not indexed* shape.

`functions/_lib/hubLinks.ts` closes it. Each hub gets a data-driven `<nav data-prerendered="hub-links">` block listing 60–80 of its own detail pages.

The two-hop payoff is the real prize: `cityDetail` **already** lists a city's venues and events as real `<a href>` links, so linking cities from `/cities` opens `/cities → /city/berlin → /venues/:slug` across the whole corpus. The missing edge was only ever hub → detail.

Three rules, none optional:

1. **Public HTML for every user agent.** `publicHubLinks.ts` caches the bounded public fragment through Cache API for five minutes, keyed by origin, route, deployment and visibility flags. Empty/error results are not cached. Cookies and authorization are never forwarded into the cache key. Full HTML and its per-request CSP nonce are not cached. Browser-like Brave crawlers receive the same links as Bing and Google.
2. **The gates are copied verbatim from the sitemap generators.** `fetchRows` *prefers the service-role key and therefore bypasses RLS*, so `safety_gated=eq.false` must be stated explicitly. Dropping it would publish venues in criminalizing countries to anonymous crawlers — measured: **1,106 venues are `seo_indexable`, non-duplicate and `safety_gated=true`**, and the hub orders by quality descending, so they would rank near the top. That is an outing risk, not a ranking bug, and it is the same defect that previously hit `villageDetail` and `personalityDetail`. `cities`/`countries` have no such column by design. A unit test enforces both the gate and its agreement with the sitemap filters.
3. **Content parity.** Every link points at a page the SPA also renders in its own listing for that route, so this stays inside the cloaking contract below — a subset of what a user sees, never more.

The `/travel` hub also exposes up to 100 published destinations with primary-source editorial provenance, independently of the general completeness-score shortlist. This gives researched guides a direct public entry path. It does not bypass publication, duplicate or shell-status gates, and the same fragment is served to every user agent.

To add a hub, add an entry to `HUBS` in `hubLinks.ts` and to `HUBS` in `scripts/seo-hub-links.mjs`.

**Why there is a post-deploy check as well as unit tests.** The production failure mode is environmental and silent: with `SUPABASE_URL` unset on the Pages project, `fetchRows` returns `[]`, `buildHubLinksHtml` returns `''` by design (a hub must never 500 over a missing link block), and the page keeps serving 200 with no links — indistinguishable from the bug it replaced. A mocked-fetch unit test cannot see that, so `scripts/seo-hub-links.mjs` asserts real link counts against a real deployment, and compares public discovery links across Google, Bing, DuckDuckGo, Apple, Yandex, Seznam and ordinary browser user agents. Brave does not advertise a distinct UA: https://search.brave.com/help/brave-search-crawler.

## Bing, Brave and IndexNow

Public canonical HTML, crawlable links, XML sitemaps and the shared robots policy support engines beyond Google. Brave does not advertise a distinct crawler user agent, so adding a made-up Bravebot rule is insufficient. Preserve identical public hub links for ordinary browser requests. Keep private, gated and deliberately noindexed content excluded.

`INDEXNOW_KEY` is a cryptographically generated 32-character lowercase hexadecimal Pages production secret. Middleware serves only its exact `/<key>.txt` ownership path as plain text, with `noindex`. Never commit the configured value or place it in reports. Configure through `wrangler pages secret put INDEXNOW_KEY --project-name queer-guide` using private stdin; a normal deployment activates the handler.

`scripts/seo-indexnow.mjs` sends an explicitly selected JSON array of changed public URLs to the shared IndexNow endpoint. Supply the key through the process environment, with the URL-list filename as the first argument. It verifies live ownership, HTTP 200 HTML, self canonicals and absence of noindex before notifying. Submissions are restricted to public queer.guide paths and batches of 100 URLs. It rejects query strings, fragments, credentials, external origins and admin routes. Run after confirmed production deployment for an ad-hoc batch.

Recently changed pages are also notified on a schedule: `.github/workflows/indexnow-submit.yml` runs `scripts/seo-indexnow-recent.mjs` every three hours. It reads the sitemaps, takes URLs whose `<lastmod>` falls within the last two days, skips those already sent for that `lastmod` (state kept in the Actions cache for 14 days), runs the same per-page checks and submits at most 700 URLs per run, news and events first. A page that fails a check is dropped on its own instead of failing the batch. Reads go to `queer-guide.pages.dev`, because Cloudflare bot management answers Actions IPs with 403 on the custom domain; the submitted URLs are the `queer.guide` canonicals. It needs the repository secret `INDEXNOW_KEY`, identical to the Pages secret. Measured 2026-12-13: before this, every IndexNow submission Bing recorded came from Cloudflare Crawler Hints and was a font, image, `favicon.ico` or `robots.txt`, never a content page. Turning Crawler Hints off in the Cloudflare dashboard (Caching → Configuration) removes that noise.

The script prints a receipt without the key. HTTP 200/202 means accepted notification, not confirmed indexing or improved rankings; 202 may still require ownership validation. IndexNow supports Bing and participating engines. Brave discovery relies on public HTML and links; this setup does not claim Brave participates in IndexNow. See [protocol documentation](https://www.indexnow.org/documentation) and [Brave crawler documentation](https://search.brave.com/help/brave-search-crawler).

## i18n / hreflang

Routes are mounted under an optional `/:locale?` segment in `src/routes.tsx`. The default locale (`en`) is served at the root path; the other ten get a two-letter prefix (`/de`, `/fr`, `/es`, `/pt`, `/it`, `/ru`, `/zh`, `/ja`, `/ko`, `/ar`).

The middleware strips the locale prefix before resolving meta and detail routes. **Every locale-prefixed URL canonicalises to the unprefixed English URL and no hreflang is emitted** (edge: `functions/_middleware.ts`; SPA: `canonicalPathFor` in `src/hooks/useMeta.ts`). Reason, measured 2026-11-22: edge meta, bot body and entity descriptions are English-only (0 of 10.9k indexable cities, ~1k of 103k venues carry a translated description), so self-canonical `/de/x` pages were ~1.1M duplicates of `/x`. Re-introduce a per-locale canonical + hreflang only for rows whose content is actually translated. Update the locale list in `functions/_lib/routeMeta.ts` (`SUPPORTED_LOCALES`) if you add or drop a language — keep it in sync with `src/i18n/languages.ts`.

To add a new detail type:

1. Confirm the table has `slug` and `updated_at` columns.
2. Add a per-type builder in `functions/_lib/detail.ts` returning `{ meta, body, jsonLd }`.
3. Add the dispatch line in `resolveDetailRoute()`.
4. Add a sub-sitemap (`functions/sitemap-<type>.xml.ts`) and register in `functions/sitemap.xml.ts`.

## Required Pages env vars

Set on the Cloudflare Pages project (`queer-guide`) under Settings → Environment variables, for both Production and Preview:

- `SUPABASE_URL` = `https://xqeacpakadqfxjxjcewc.supabase.co`
- `SUPABASE_ANON_KEY` (RLS-respecting; safe to set) **or** `SUPABASE_SERVICE_ROLE_KEY`

Without these, the dynamic sitemaps return an empty `<urlset>` and detail pages fall back to slug-derived static metadata. The static sitemap and Phase 1/2 head rewriting still work.

## Landing pages

Some URLs don't exist as SPA routes — handing them to the SPA would render 404, which is a cloaking risk if we then served different content to bots. For these we serve a complete standalone HTML response from the middleware (bypassing `next()`):

| Pattern | Source | Schema.org @type |
|---|---|---|
| `/spaces/:tag` | `venues` filtered by `tags` | `ItemList` + `BreadcrumbList` |
| `/pride/:year` | `events` where `event_type=pride` for the given year | `BreadcrumbList` |
| `/pride/:year/:city` | `events` filtered by `event_type=pride` + `city_id` | `BreadcrumbList` |

Identity tag list, supported Pride year range, and the per-tag editorial copy live in `functions/_lib/landing.ts` (`IDENTITY_TAGS`, `PRIDE_YEAR_MIN`, `PRIDE_YEAR_MAX`). Add new identity tags by editing that file.

These pages are HTML-only (no JS, minimal inline CSS). Every link is a regular `<a href>` to a real SPA route, so users land back in the SPA on the next click.

## CI guardrails

| Workflow | Trigger | Asserts |
|---|---|---|
| `seo-check.yml` | After every Pages deploy + daily 06:00 UTC | **15 static routes:** title uniqueness, length bounds, canonical correctness, og:image absoluteness, JSON-LD on `/`, hreflang count, bot-UA `<h1>` injection. **Plus 8 detail routes** sampled from the live sitemaps: 200, canonical, JSON-LD present, bot `<h1>`, title/description upper bounds |
| `lighthouse.yml` | After every Pages deploy + Mondays 07:00 UTC | Lighthouse scores for performance/a11y/SEO/best-practices on 6 key routes. Reports uploaded as artifacts. |
| `sitemap-freshness.yml` | Daily 05:00 UTC | Each sub-sitemap returns 200 and clears a **real** `minEntries` floor (~60% of its live count); `maxAgeDays` on the continuously-written types (news, events, landings) |

### Two things these did not assert before 2026-09-10

Both were fixed; the reasoning matters more than the fix.

**`minEntries: 0` is not a lenient floor, it is the absence of one.** News, blog, hotels, villages and tags all sat at `0`, so an empty sitemap passed. Three were in fact degraded and nothing alarmed: `sitemap-blog.xml` served **0 entries** against a `blog_posts` table that **does not exist** (its `.catch(() => [])` turned the missing relation into an empty list and a 200 response), while hotels and villages had been frozen for 84 and 94 days. The blog sitemap has been removed entirely — `/blog` is a single CMS page, not a post archive, so it belongs to `sitemap-static.xml`. Floors are now ~60% of live counts, so churn does not trip them but a collapse does.

**`seo-check` covered only the 15 static routes** — none of the ~61,700 detail URLs. It now samples one live URL per type, discovered from the sitemaps at runtime rather than hardcoded, so it cannot pin a slug that later 404s. Detail titles are deliberately **not** held to `TITLE_MIN`: `Eunuch | Queer Guide` is 20 characters and correct, so the hub bound would fail by construction on real pages.

**When measuring title/description length, decode HTML entities first.** `functions/_lib/detail.ts` truncates to `MAX_DESC` and *then* escapes, so each `"` becomes `&quot;` and adds 5 raw characters. `/city/salinas-us-fre8j` reads 163 raw and **153 rendered** — it is correct, and the first version of this check reported it as a defect. Google measures the rendered text. Do not "fix" the truncation to satisfy a raw-byte ruler.

Note the sitemap index's own `<lastmod>` is **generation time, not data time** — all entries read today's date, including sitemaps whose content is months old. It is not a freshness signal.
| `search-console-report.yml` | Manual notice only | Reporting moved to a private repository. This public workflow has no Google credentials and cannot publish analytics. |

Search Console reporting is configured in the private `tmaeder/queer-guide-seo-reports` repository. Weekly workflow runs Mondays at 08:00 UTC with keyless read-only Google authentication. Reports, query data, page metrics and analysis remain private. Do not copy them into this public repository or its Actions logs.

All workflows accept a `workflow_dispatch` invocation so you can run them on demand.

### Wiring up Search Console reporting

**The domain is already verified.** `dig +short TXT queer.guide` returns a `google-site-verification=…` record, so the property exists as a DNS-verified **Domain** property. That fixes the property string exactly — `sc-domain:queer.guide`. A URL-prefix property would be `https://queer.guide/` *with* the trailing slash; they are different properties and are not interchangeable, which is what a 404 from the API means.

1. Google Cloud Console → IAM → **Service Accounts** → create one → **Keys** → Add key → **JSON**. (Enabling the "Google Search Console API" on that project is optional for read access but harmless.)
2. Search Console → the `queer.guide` **Domain** property → Settings → **Users and permissions** → add the service account's `…@….iam.gserviceaccount.com` address with permission **Full**. *Restricted is not enough* — the API returns 403.
3. Set both secrets **from the file, never by pasting**:
   ```
   gh secret set GOOGLE_SERVICE_ACCOUNT_KEY < key.json
   gh secret set SEARCH_CONSOLE_PROPERTY --body 'sc-domain:queer.guide'
   ```
   Pasting is what flattens the `\n` escapes inside `private_key`, and the resulting failure is an opaque OpenSSL `DECODER routines::unsupported`.
4. `gh workflow run search-console-report.yml` for an immediate first report instead of waiting for Monday. It writes `reports/seo-weekly-YYYY-WW.md` and commits it itself.

**The report window ends three days ago, deliberately.** Search Console's Performance data lands 2–3 days late, so a window running through *today* spends roughly three of its seven days on days that return nothing — the report stays truthful but silently describes about four days, and week-on-week comparisons run low by a varying amount. `LAG_DAYS` (default 3) shifts the whole window back; `LOOKBACK_DAYS` (default 7) sets its width.

Every first-run failure is named by the script rather than dumped: a 403 tells you which service-account address needs granting, a 404 explains the domain-vs-URL-prefix distinction, a non-JSON secret and an OAuth-client-secret-instead-of-a-service-account-key are each identified, and an unusable PEM points at the paste. **Missing secrets exit 0, not non-zero** — a skip is not a failure, and treating it as one is what kept this workflow permanently red before.

## Submitting to search engines

After major sitemap changes, submit `https://queer.guide/sitemap.xml` to:

- Google Search Console → Sitemaps
- Bing Webmaster Tools → Sitemaps

Both then crawl the index and fan out to per-type sitemaps automatically.

## Cloaking note

Every visitor receives the same public prerendered content and discovery links before JavaScript runs. React then renders the interactive interface. Injected content must faithfully represent the published content available in that interface, with identical safety and publication gates. Adding a crawler user-agent token is not required to expose public HTML to a new search engine.

If you change body content, keep that contract. The H1 and key facts the crawler sees should also appear (visually or programmatically) for real users when the SPA renders.

## Common pitfalls

- **iCloud blob eviction.** This repo lives in an iCloud-synced folder. `.git` blob objects can be evicted, causing `git checkout` to silently leave files at stale versions. If you branch off `origin/main` and see surprising diffs, run `git fetch origin main` (forces blob fetch) before branching, or `brctl download .git` from a parent path inside the iCloud library.
- **Adding `<meta>` tags to `index.html`.** The middleware *appends* head tags rather than replacing, so `index.html` provides defaults (the *first* tag) but the middleware-injected version (the *last* tag) wins per crawler precedence. Don't fight the middleware in `index.html` — change `routeMeta.ts` instead.
- **Per-route caching.** Detail pages set `Cache-Control: public, s-maxage=300`; public content no longer varies by user agent. If you're debugging stale content on the edge, purge via the Cloudflare API or wait 5 minutes.
- **Forgetting `seo-check.mjs`.** When you add a route, add it to `ROUTES` in `scripts/seo-check.mjs` so CI catches regressions.
