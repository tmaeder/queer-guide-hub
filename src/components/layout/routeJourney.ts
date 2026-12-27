import { findActiveIntent, INTENT_TRACK } from '@/config/navigation';
import { stripLocale } from '@/lib/locale';

export type JourneyTrack = 'pink' | 'blue' | 'green' | 'yellow';

const MOTION_FREE_PREFIXES = [
  '/admin',
  '/help',
  '/support',
  '/tags/rights-by-country/trans',
  '/report',
  '/safety',
  '/sos',
];

export function isRouteMotionAllowed(pathname: string): boolean {
  const path = stripLocale(pathname);
  return !MOTION_FREE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function routeJourneyTrack(pathname: string): JourneyTrack {
  const path = stripLocale(pathname);
  const intentId = findActiveIntent(path)?.id;
  // Match the navigation on Knowledge and News, including their child routes.
  if (intentId === 'glossary' || intentId === 'news') return INTENT_TRACK[intentId];

  const segment = path.split('/').filter(Boolean)[0] ?? '';
  if (['people', 'community', 'groups', 'hub', 'messages', 'intimate'].includes(segment)) {
    return 'green';
  }
  if (
    ['cities', 'countries', 'places', 'place', 'villages', 'map', 'travel', 'hotels'].includes(
      segment,
    )
  ) {
    return 'blue';
  }
  if (['guides', 'history', 'marketplace', 'podcasts', 'sitemap'].includes(segment)) {
    return 'yellow';
  }
  return 'pink';
}

// Segments whose URL word is not the name a reader would recognise. Everything
// else shows its segment as written ("search", "meet", "tags").
const STATION_LABELS: Record<string, string> = {
  auth: 'Sign in',
};

export function routeStationName(pathname: string): string {
  const path = stripLocale(pathname);
  const segment = path.split('/').filter(Boolean)[0];
  if (!segment) return 'queer.guide';
  return STATION_LABELS[segment] ?? segment.replaceAll('-', ' ');
}
