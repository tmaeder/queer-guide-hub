import { useTranslation } from 'react-i18next';
import { useTourPrice } from '@/hooks/useTourPrice';
import { localizedField } from '@/lib/localizeContent';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TourDestinationSafety } from '@/components/events/TourDestinationSafety';
import {
  tourSchedule,
  tourDestinationLabel,
  tourSection,
  tourSectionPath,
  type TourDeparture,
} from '@/lib/tours';

export function EventTourPrice({ tour }: { tour: TourDeparture }) {
  const { t } = useTranslation();
  const { price } = useTourPrice(tour);
  return price ? t('events.tour.priceFrom', { price }) : t('events.tour.priceOnRequest');
}

export function EventTourDetails({
  tour,
  bookingOpen,
  presentation = 'default',
}: {
  tour: TourDeparture;
  bookingOpen: boolean;
  presentation?: 'default' | 'editorial';
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const { price, original } = useTourPrice(tour);
  const description = localizedField(
    tour.description ?? [tour.summary, tour.schedule_note].filter(Boolean).join('\n\n'),
    tour.description_i18n,
    locale,
  );
  return (
    <div className={presentation === 'editorial' ? 'space-y-8' : 'space-y-4'}>
      <TourDestinationSafety codes={tour.country_codes} />
      <dl
        className={
          presentation === 'editorial'
            ? 'grid gap-x-8 gap-y-6 rounded-container bg-card p-6 sm:grid-cols-2'
            : 'grid gap-4 sm:grid-cols-2'
        }
      >
        {[
          [t('events.tour.operator'), tour.source_name],
          [t('events.tour.typeLabel'), t(`events.tour.type.${tour.tour_type}`)],
          [
            t('events.tour.length'),
            tour.duration_days ? t('events.tour.days', { count: tour.duration_days }) : null,
          ],
          [
            t('events.tour.destinations'),
            tour.destinations
              .map((value) => tourDestinationLabel(value, i18n.language || 'en', t))
              .join(' · '),
          ],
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
      {bookingOpen && price !== original && original && (
        <p className="text-13 text-muted-foreground">
          {t('events.tour.operatorPrice', { price: original })}
        </p>
      )}
      {description && (
        <p className="max-w-reading whitespace-pre-line text-base leading-relaxed">{description}</p>
      )}
      <p className="text-13 text-muted-foreground">
        {t('events.tour.checked', {
          date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
            new Date(tour.checked_at),
          ),
        })}
      </p>
      {presentation !== 'editorial' && (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={tour.source_url} target="_blank" rel="noopener noreferrer">
              {t(bookingOpen ? 'events.tour.viewOperator' : 'events.tour.source')}
            </a>
          </Button>
          <Button asChild variant="ghost">
            <LocalizedLink to={tourSectionPath(tourSection(tour))}>
              {t(tourSection(tour) === 'retreats' ? 'events.retreat.all' : 'events.tour.all')}
            </LocalizedLink>
          </Button>
        </div>
      )}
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
      {presentation !== 'editorial' && (
        <p className="text-13 text-muted-foreground">{t('events.tour.checkOperator')}</p>
      )}
    </div>
  );
}
