import { Heart, MapPinned, Plane, UserCheck, Users } from '@/components/icons';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { stripLocale } from '@/lib/locale';
import { peopleContextHref, readPeopleContext } from '@/lib/peopleContext';
import { MEET_NAV } from '@/config/meetNavigation';
import { cn } from '@/lib/utils';

const PEOPLE_MODES = [
  { to: '/people/members', key: 'meet.nav.members', label: 'Members', icon: Users },
  {
    to: '/people/find-friends',
    key: 'meet.nav.findFriends',
    label: 'Find friends',
    icon: UserCheck,
  },
  { to: '/people/travel', key: 'meet.nav.travel', label: 'Travel buddies', icon: Plane },
  { to: '/people/nearby', key: 'meet.nav.nearby', label: 'Nearby', icon: MapPinned },
] as const;

const DATING_MODES = [
  { to: '/people/dating', key: 'meet.nav.dating', label: 'Dating', icon: Heart },
  { to: '/people/cruising', key: 'meet.nav.cruising', label: 'Cruising', icon: MapPinned },
] as const;

function matches(pathname: string, target: string) {
  return pathname === target || pathname.startsWith(`${target}/`);
}

/** Five task destinations, with discovery modes disclosed within their area. */
export function PeopleNav({ className }: { className?: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const pathname = stripLocale(location.pathname).replace(/\/+$/, '') || '/';
  const context = readPeopleContext(new URLSearchParams(location.search));
  const peopleActive = PEOPLE_MODES.some(({ to }) => matches(pathname, to));
  const datingActive = DATING_MODES.some(({ to }) => matches(pathname, to));
  const modes = peopleActive ? PEOPLE_MODES : datingActive ? DATING_MODES : [];

  return (
    <nav
      aria-label={t('people.nav.label', 'People sections')}
      className={cn('min-w-0 space-y-4 border-b border-border-hairline pb-4', className)}
    >
      <ul className="m-0 flex list-none gap-1 overflow-x-auto p-0">
        {MEET_NAV.map(({ to, labelKey, fallback, icon: Icon }) => {
          const active =
            to === '/people'
              ? pathname === to
              : to === '/people/members'
                ? peopleActive
                : to === '/people/dating'
                  ? datingActive
                  : matches(pathname, to);
          return (
            <li key={to} className="shrink-0">
              <LocalizedLink
                to={peopleContextHref(to, context)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-2 whitespace-nowrap px-2 text-sm font-medium sm:px-4 no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  active
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="hidden h-4 w-4 sm:block" aria-hidden />
                {t(labelKey, fallback)}
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
      {modes.length > 0 ? (
        <ul
          aria-label={t('meet.nav.modes', 'People modes')}
          className="m-0 flex list-none gap-1 overflow-x-auto p-0"
        >
          {modes.map(({ to, key, label }) => (
            <li key={to} className="shrink-0">
              <LocalizedLink
                to={peopleContextHref(to, context)}
                aria-current={matches(pathname, to) ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-4 text-sm no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  matches(pathname, to)
                    ? 'border-foreground font-semibold'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {t(key, label)}
              </LocalizedLink>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  );
}
