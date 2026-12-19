import { useTranslation } from 'react-i18next';
import { Calendar, Flag, Ship, Compass, Leaf } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useSearchParams } from 'react-router';
import { sharedDiscoveryParams } from '@/utils/eventsQueryString';
import { cn } from '@/lib/utils';

export function EventsDirectoryNav({
  active,
}: {
  active: 'events' | 'festivals' | 'cruises' | 'tours' | 'retreats';
}) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const shared = sharedDiscoveryParams(params).toString();
  return (
    <nav
      aria-label={t('festivals.browseLabel', 'Browse events and festivals')}
      className="flex flex-wrap gap-2"
    >
      {(
        [
          { id: 'events', to: '/events', label: t('header.nav.events', 'Events'), Icon: Calendar },
          {
            id: 'festivals',
            to: '/festivals',
            label: t('header.nav.festivals', 'Festivals'),
            Icon: Flag,
          },
          {
            id: 'tours',
            to: '/events/tours',
            label: t('events.tour.title'),
            Icon: Compass,
          },
          {
            id: 'retreats',
            to: '/events/retreats',
            label: t('events.retreat.title'),
            Icon: Leaf,
          },
          {
            id: 'cruises',
            to: '/events/cruises',
            label: t('header.nav.cruises', 'Cruises'),
            Icon: Ship,
          },
        ] as const
      ).map(({ id, to, label, Icon }) => (
        <LocalizedLink
          key={id}
          to={`${to}${shared ? `?${shared}` : ''}`}
          aria-current={active === id ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center gap-2 rounded-element px-4 text-sm font-bold no-underline transition-colors',
            active === id
              ? 'bg-foreground text-background'
              : 'bg-card text-foreground hover:bg-muted',
          )}
        >
          <Icon size={16} aria-hidden />
          {label}
        </LocalizedLink>
      ))}
    </nav>
  );
}
