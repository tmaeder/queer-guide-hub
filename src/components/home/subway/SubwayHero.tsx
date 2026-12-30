import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { PageContainer } from '@/components/layout/PageContainer';
import { HeroSearch } from './HeroSearch';
import { HomeCityFeature } from './HomeCityFeature';

const discoveryLinks = [
  {
    to: '/venues',
    icon: 'near-you',
    color: 'bg-track-pink',
    label: 'home.discovery.places',
    fallback: 'Browse places',
  },
  {
    to: '/events',
    icon: 'events',
    color: 'bg-track-blue',
    label: 'home.discovery.events',
    fallback: 'Find events',
  },
  {
    to: '/map',
    icon: 'map',
    color: 'bg-track-green',
    label: 'home.discovery.openMap',
    fallback: 'Open the map',
  },
] as const;

export function SubwayHero() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();

  return (
    <header className="subway-hero">
      <PageContainer
        flush
        className="grid items-center gap-4 py-4 sm:py-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-10 lg:gap-y-4 lg:py-8"
      >
        <div className="min-w-0 lg:self-end lg:last-of-type:row-span-2 lg:last-of-type:self-center">
          <h1 className="max-w-[17ch] break-words font-display [font-size:clamp(2.25rem,10vw,3.25rem)] leading-[1.03] sm:text-display lg:text-hero rtl:font-sans rtl:font-bold">
            {t('home.discovery.title', 'Find queer places and events')}
          </h1>
          <p className="mt-4 max-w-[48ch] text-pretty text-15 text-muted-foreground sm:text-body-lg">
            {t(
              'home.discovery.subtitle',
              'Bars, cafés, community spaces and upcoming events near home or at your destination.',
            )}
          </p>
          <div className="mt-4 sm:mt-6">
            <HeroSearch />
          </div>
          <nav
            aria-label={t('home.discovery.navigation', 'Find places and events')}
            className="mt-4"
          >
            <ul className="grid grid-cols-3 gap-2">
              {discoveryLinks.map(({ to, icon, color, label, fallback }) => (
                <li key={to} className="min-w-0">
                  <LocalizedLink
                    to={to}
                    className="group flex h-full min-h-11 flex-col items-center justify-center gap-1.5 rounded-container bg-card px-1 py-2 text-center text-13 font-bold no-underline shadow-soft transition-colors hover:bg-foreground hover:text-background sm:flex-row sm:px-2"
                  >
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-full text-track-ring motion-safe:transition-transform motion-safe:group-hover:-rotate-12 motion-safe:group-hover:scale-110 ${color}`}
                    >
                      <TransitIcon name={icon} size={19} />
                    </span>
                    <span className="min-w-0 break-words leading-tight">{t(label, fallback)}</span>
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <HomeCityFeature />
        {!loading && !user && (
          <div className="flex flex-wrap items-center gap-2 lg:self-start">
            <Button asChild>
              <LocalizedLink to="/auth?mode=signup&source=home_hero&redirect=%2Fhub%2Fsaved">
                {t('home.registration.cta', 'Create free account')}
              </LocalizedLink>
            </Button>
            <p className="min-w-36 flex-1 text-13 text-muted-foreground">
              {t('home.registration.benefit', 'Save places and events. Build your next trip.')}
            </p>
          </div>
        )}
      </PageContainer>
    </header>
  );
}
