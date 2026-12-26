import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { toR2ImageUrl } from '@/utils/imageHost';
import { isSupportedLocale } from '@/i18n/languages';
import { SITE_NAME, withSiteName } from '@/lib/siteTitle';

export interface MetaOptions {
  title?: string;
  description?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogType?: string;
  canonicalPath?: string;
  /**
   * Keep the locale prefix in the canonical. Only for pages translated end to
   * end, which the edge lists in functions/_lib/translatedRoutes.ts.
   */
  selfCanonical?: boolean;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
  /** When true, sets `<meta name="robots" content="noindex,nofollow">`. Cleared on unmount. */
  noIndex?: boolean;
}

const BASE_URL = 'https://queer.guide';

/**
 * Locale-prefixed pages canonicalise to the English URL, same rule as the
 * edge (functions/_middleware.ts): entity content is English-only, so
 * /de/x would otherwise be a self-canonical duplicate of /x.
 */
export function canonicalPathFor(pathname: string): string {
  const [, first, ...rest] = pathname.split('/');
  if (!first || !isSupportedLocale(first)) return pathname;
  return `/${rest.join('/')}`;
}
const DEFAULT_TITLE = SITE_NAME;
const DEFAULT_DESCRIPTION =
  'Connecting the LGBTQ+ community with safe spaces, events, businesses, and each other.';
const DEFAULT_OG_IMAGE = `${BASE_URL}/images/og-image.png`;

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href: string): void {
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

// @types where the edge block (functions/_lib/detail.ts) is canonical: when
// the document already carries one for this URL, the app adds no second copy.
const EDGE_CANONICAL_TYPES = new Set([
  'Product',
  'Event',
  'NewsArticle',
  'Article',
  'PodcastSeries',
  'DefinedTerm',
  // functions/_lib/datasetJsonLd.ts (rights pages): its Dataset carries the
  // downloads and source datasets the app's thinner one lacks.
  'Dataset',
  // Venues: the edge emits a LocalBusiness subtype (mapVenueType in
  // functions/_lib/detail.ts) with rating, hours and sameAs; the app's is a
  // plain LocalBusiness subset. Subtypes are folded in by typeFamily().
  'LocalBusiness',
  // Organisations: both sides build it with src/lib/organizationMeta.ts; the
  // edge row also has address and founding date.
  'Organization',
]);

/** schema.org LocalBusiness subtypes the edge emits for venues. */
const LOCAL_BUSINESS_SUBTYPES = new Set([
  'BarOrPub',
  'CafeOrCoffeeShop',
  'NightClub',
  'Restaurant',
  'LodgingBusiness',
  'Store',
]);

function typeFamily(type: string): string {
  return LOCAL_BUSINESS_SUBTYPES.has(type) ? 'LocalBusiness' : type;
}

/**
 * Edge-rendered JSON-LD (`data-qg-edge="<path>"`, functions/_middleware.ts)
 * describes the URL the document was loaded for. Drop it once the SPA has
 * navigated elsewhere; return the @types still valid for the current URL.
 */
function syncEdgeJsonLd(): Set<string> {
  const here = window.location.pathname;
  const types = new Set<string>();
  document.querySelectorAll<HTMLScriptElement>('script[data-qg-edge]').forEach((el) => {
    if (el.dataset.qgEdge !== here) {
      el.remove();
      return;
    }
    try {
      const type = JSON.parse(el.textContent || '')['@type'];
      if (typeof type === 'string') types.add(typeFamily(type));
    } catch {
      /* not ours to judge */
    }
  });
  return types;
}

function setJsonLd(data: Record<string, unknown> | Record<string, unknown>[]): void {
  // Remove any existing JSON-LD we previously injected
  document.querySelectorAll('script[data-meta-jsonld]').forEach((el) => el.remove());

  const edgeTypes = syncEdgeJsonLd();
  const items = (Array.isArray(data) ? data : [data]).filter((item) => {
    const type = item['@type'];
    if (typeof type !== 'string') return true;
    const family = typeFamily(type);
    return !(EDGE_CANONICAL_TYPES.has(family) && edgeTypes.has(family));
  });
  items.forEach((item) => {
    const script = document.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute('data-meta-jsonld', 'true');
    script.textContent = JSON.stringify(item);
    document.head.appendChild(script);
  });
}

/**
 * Sets <title>, meta tags, canonical URL, and optional JSON-LD for the current page.
 * Cleans up JSON-LD on unmount. Title/meta are reset to defaults on unmount so
 * SPA navigation never leaves stale tags behind.
 */
export function useMeta(options: MetaOptions = {}): void {
  const { pathname } = useLocation();

  // Serialized so the effect can depend on the CONTENT of jsonLd rather than
  // the object identity, which is fresh on every render and would loop.
  //
  // Without this dep, `jsonLd` was captured on the first render and never
  // updated — so any page building it from fetched data published the
  // placeholder it had before the fetch resolved. On /help that meant the
  // EmergencyService block never once carried a telephone number: it was
  // computed while the hotline list was still empty.
  const jsonLdKey = options.jsonLd ? JSON.stringify(options.jsonLd) : '';

  useEffect(() => {
    const {
      title,
      description,
      ogTitle,
      ogDescription,
      ogImage,
      ogType = 'website',
      canonicalPath,
      selfCanonical,
      jsonLd,
      noIndex,
    } = options;

    // Titles may arrive with or without the brand; it is printed once.
    const fullTitle = withSiteName(title);
    const desc = description || DEFAULT_DESCRIPTION;
    const canonical = `${BASE_URL}${selfCanonical ? pathname : (canonicalPath ?? canonicalPathFor(pathname))}`;
    // Unlike an inline image, a share-card image must be a fully qualified URL.
    // Keep already-selected public images and the existing R2/age-gate policy.
    const image = ogImage || DEFAULT_OG_IMAGE;
    const cardImage = toR2ImageUrl(
      image.startsWith('/') && !image.startsWith('//') ? `${BASE_URL}${image}` : image,
    );

    document.title = fullTitle;

    setMetaTag('name', 'description', desc);
    setMetaTag('property', 'og:title', ogTitle || fullTitle);
    setMetaTag('property', 'og:description', ogDescription || desc);
    setMetaTag('property', 'og:image', cardImage);
    setMetaTag('property', 'og:type', ogType);
    setMetaTag('property', 'og:url', canonical);
    setMetaTag('name', 'twitter:card', 'summary_large_image');
    setMetaTag('name', 'twitter:title', ogTitle || fullTitle);
    setMetaTag('name', 'twitter:description', ogDescription || desc);
    setMetaTag('name', 'twitter:image', cardImage);

    setCanonical(canonical);

    if (jsonLd) {
      setJsonLd(jsonLd);
    } else {
      syncEdgeJsonLd();
    }

    // Robots noindex for gated / non-indexable pages (P0-3 age gate, etc.).
    if (noIndex) {
      setMetaTag('name', 'robots', 'noindex,nofollow');
    } else {
      // Make sure no stale noindex carries over from a previous page.
      document.querySelector('meta[name="robots"]')?.remove();
    }

    // Cleanup on unmount — reset to defaults so stale tags don't persist
    return () => {
      document.title = DEFAULT_TITLE;
      setMetaTag('name', 'description', DEFAULT_DESCRIPTION);
      setMetaTag('property', 'og:title', DEFAULT_TITLE);
      setMetaTag('property', 'og:description', DEFAULT_DESCRIPTION);
      setMetaTag('property', 'og:image', DEFAULT_OG_IMAGE);
      setMetaTag('property', 'og:type', 'website');
      setMetaTag('property', 'og:url', BASE_URL);
      setMetaTag('name', 'twitter:title', DEFAULT_TITLE);
      setMetaTag('name', 'twitter:description', DEFAULT_DESCRIPTION);
      setMetaTag('name', 'twitter:image', DEFAULT_OG_IMAGE);
      document.querySelector('meta[name="robots"]')?.remove();
      document.querySelectorAll('script[data-meta-jsonld]').forEach((el) => el.remove());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pathname,
    options.title,
    options.description,
    options.canonicalPath,
    options.selfCanonical,
    options.noIndex,
    jsonLdKey,
  ]);
}
