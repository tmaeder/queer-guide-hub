import type { TransitIconName } from '@/components/transit/transitIconPaths';
import { type LucideIcon, Layers } from '@/components/icons';
import { TRACK_BG } from '@/components/transit/routeBulletMap';
import { cn } from '@/lib/utils';
import { RouteBullet } from '@/components/transit/RouteBullet';

// CMS table IDs differ from the public search entity names.
const entities: Record<string, string> = {
  venues: 'venue',
  events: 'event',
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

const eventIcons: Record<string, TransitIconName> = {
  tours: 'route',
  cruises: 'compass',
  festival_events: 'ticket',
  festivals: 'stage',
};

export function ContentBullet({
  id,
  size,
  icon: Icon = Layers,
}: {
  id: string;
  size: number;
  icon?: LucideIcon;
}) {
  if (eventIcons[id])
    return <RouteBullet type="event" icon={eventIcons[id]} size={size} decorative />;
  const entity = entities[id];
  if (entity) return <RouteBullet type={entity} size={size} decorative />;

  // Keep distinct CMS icons for subtypes that share a public line.
  const track = id.startsWith('competition')
    ? 'yellow'
    : id.startsWith('cultural_')
      ? 'pink'
      : id === 'news_sources'
        ? 'blue'
        : undefined;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={cn(
        'transit-marker grid shrink-0 place-items-center rounded-full border-2',
        track
          ? [TRACK_BG[track], 'border-track-ring text-track-ring']
          : 'border-transparent bg-muted text-foreground',
      )}
    >
      <Icon size={Math.round(size * 0.55)} />
    </span>
  );
}
