import { RouteBullet } from '@/components/transit/RouteBullet';

// CMS table IDs differ from the public search entity names.
const entities: Record<string, string> = {
  venues: 'venue',
  events: 'event',
  festivals: 'event',
  festival_events: 'event',
  tours: 'event',
  cruises: 'event',
  community_groups: 'group',
  guides: 'guide',
  cities: 'city',
  countries: 'country',
  queer_villages: 'queer_village',
  personalities: 'personality',
  news_articles: 'news',
  marketplace_listings: 'marketplace',
  hotels: 'hotel',
  organizations: 'organization',
  landmarks: 'landmark',
  milestones: 'milestone',
  unified_tags: 'tag',
  cms_pages: 'page',
};

export function ContentBullet({
  id,
  size,
  fallback,
}: {
  id: string;
  size: number;
  fallback?: React.ReactNode;
}) {
  const entity = entities[id];
  return entity ? <RouteBullet type={entity} size={size} decorative /> : (fallback ?? null);
}
