import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TourDestinationSafety } from '@/components/events/TourDestinationSafety';
import { tourPrice, tourSchedule, type TourDeparture } from '@/lib/tours';

export function EventTourDetails({
  tour,
  bookingOpen,
}: {
  tour: TourDeparture;
  bookingOpen: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const price = tourPrice(tour, locale);
  return (
    <div className="space-y-4">
      <TourDestinationSafety codes={tour.country_codes} />
      <dl className="grid gap-4 sm:grid-cols-2">
        {[
          [t('events.tour.operator'), tour.source_name],
          [t('events.tour.destinations'), tour.destinations.join(' · ')],
          [t('events.tour.packageDates'), tourSchedule(tour, locale)],
          [t('events.tour.audienceLabel'), t(`events.tour.audience.${tour.audience}`)],
          ...(bookingOpen
            ? [[t('events.tour.booking'), t(`events.tour.status.${tour.booking_status}`)]]
            : []),
          ...(bookingOpen && price
            ? [[t('events.tour.priceLabel'), t('events.tour.priceFrom', { price })]]
            : []),
        ].map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt className="text-13 text-muted-foreground">{label}</dt>
              <dd className="mt-1 font-semibold">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {tour.schedule_note && <p className="text-13 text-muted-foreground">{tour.schedule_note}</p>}
      <p className="text-13 text-muted-foreground">
        {t('events.tour.checked', {
          date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
            new Date(tour.checked_at),
          ),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a href={tour.source_url} target="_blank" rel="noopener noreferrer">
            {t(bookingOpen ? 'events.tour.viewOperator' : 'events.tour.source')}
          </a>
        </Button>
        <Button asChild variant="ghost">
          <LocalizedLink to="/events/tours">{t('events.tour.all')}</LocalizedLink>
        </Button>
      </div>
      {!!tour.alternate_urls?.length && (
        <div className="space-y-2">
          <p className="text-13 font-semibold">{t('events.tour.otherSources')}</p>
          <ul className="space-y-1 text-13">
            {tour.alternate_urls.map((url) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {new URL(url).hostname}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-13 text-muted-foreground">{t('events.tour.checkOperator')}</p>
    </div>
  );
}
