import { useTranslation } from 'react-i18next';
import { CalendarDays, TrendingUp, Sun } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Image } from '@/components/ui/Image';
import { getFallbackImage } from '@/utils/fallbackImages';
import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { useGoNowDestinations, type GoNowReason } from '@/hooks/useGoNowDestinations';
import { CityNetwork } from '@/components/home/subway/CityNetwork';
import { hasCityNetwork } from '@/components/home/subway/cityNetworkAvailability';

const REASON_ICON: Record<GoNowReason['kind'], typeof CalendarDays> = {
  event: CalendarDays,
  season: Sun,
  trending: TrendingUp,
};

/**
 * Month-aware "go now" rail: destination cards with one reason line
 * (an upcoming pride/festival, a best-time-to-visit match, or trending).
 * Static on purpose — /travel is outside the sanctioned motion zones.
 */
export function GoNowRail() {
  const { t } = useTranslation();
  const { data, isLoading } = useGoNowDestinations(6);

  const monthName = new Date().toLocaleDateString(undefined, { month: 'long' });

  if (isLoading) return <RailSkeleton />;
  if (!data || data.length < 3) return null;

  return (
    <section aria-labelledby="travel-go-now-heading" className="mb-12">
      <header className="mb-4">
        <h3 id="travel-go-now-heading" className="text-headline font-bold tracking-tight">
          {t('pages.travel.goNow.heading', 'Go now — {{month}}', { month: monthName })}
        </h3>
      </header>

      <ScrollArea className="-mx-6 -mt-4 -mb-8">
        <ul className="flex gap-4 px-6 pt-4 pb-12">
          {data.map((d) => {
            const fallback = getFallbackImage('place', d.cityId);
            const img = isValidImageUrl(d.imageUrl) ? d.imageUrl : null;
            // No real photo but a real network: draw the city instead of the
            // shared stock pool, which shows a skyline that is not this place.
            const showNetwork = !img && hasCityNetwork(d.slug);
            const ReasonIcon = REASON_ICON[d.reason.kind];
            const reasonLabel =
              d.reason.kind === 'trending'
                ? t('pages.travel.goNow.trending', 'Trending now')
                : d.reason.label;
            return (
              <li key={d.cityId} className="w-[200px] shrink-0 snap-start sm:w-[240px]">
                <LocalizedLink
                  to={`/city/${d.slug || d.cityId}`}
                  className="group block h-full overflow-hidden rounded-container bg-card text-foreground no-underline"
                >
                  {showNetwork ? (
                    <div className="flex aspect-[3/2] items-center justify-center bg-background p-4">
                      <CityNetwork slug={d.slug} variant="thumb" className="h-full" />
                    </div>
                  ) : (
                    <Image
                      src={img ?? fallback}
                      alt={d.name}
                      aspect="auto"
                      backdrop
                      rounded="none"
                      sizes="240px"
                      frameClassName="aspect-[3/2]"
                    />
                  )}
                  <div className="p-4">
                    <p className="text-title font-bold leading-tight">{d.name}</p>
                    {d.countryName && <p className="mt-0.5 text-13 opacity-90">{d.countryName}</p>}
                    <p className="mt-2 flex items-center gap-1.5 text-13 opacity-90">
                      <ReasonIcon size={13} aria-hidden className="shrink-0" />
                      <span className="line-clamp-1">{reasonLabel}</span>
                    </p>
                  </div>
                </LocalizedLink>
              </li>
            );
          })}
        </ul>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </section>
  );
}

function RailSkeleton() {
  return (
    <section aria-hidden className="mb-12">
      <div className="mb-4 h-6 w-48 bg-muted" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton
            key={i}
            variant="rectangular"
            className="aspect-[3/4] w-[200px] shrink-0 rounded-container sm:w-[240px]"
          />
        ))}
      </div>
    </section>
  );
}
