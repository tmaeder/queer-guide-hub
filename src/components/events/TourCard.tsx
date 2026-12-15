import { useTranslation } from 'react-i18next';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { Card } from '@/components/ui/card';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Compass, ShieldAlert } from '@/components/icons';
import { portRiskKind } from '@/lib/cruise';
import {
  tourSchedule,
  tourDestinationLabel,
  type TourDeparture,
  type TourDestinationRisk,
} from '@/lib/tours';
import { useTourPrice } from '@/hooks/useTourPrice';
import { localizedField } from '@/lib/localizeContent';
import { TourPhoto } from '@/components/events/TourPhoto';

export function TourCard({
  tour,
  past = false,
  risks = [],
}: {
  tour: TourDeparture;
  past?: boolean;
  risks?: TourDestinationRisk[];
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const schedule = tourSchedule(tour, locale);
  const { price: currentPrice } = useTourPrice(tour);
  const price = !past ? currentPrice : null;
  const title = localizedField(tour.title, tour.title_i18n, locale);
  const guide = tour.tour_type === 'travel_guide';
  const warnings = risks.filter(
    (item) => tour.country_codes.includes(item.country.code) && portRiskKind(item.risk),
  );
  return (
    <CardHoverEffect>
      <Card hoverable="group" className="flex h-full flex-col overflow-hidden">
        <TourPhoto tour={tour} />
        <div className="flex flex-1 flex-col gap-4 p-6">
          <div className="flex items-start justify-between gap-4">
            <p className="text-2xs uppercase tracking-wide text-muted-foreground">
              {tour.source_name}
            </p>
            <Compass className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </div>
          <div>
            <p className="mb-2 text-13 text-muted-foreground">
              {tour.destinations
                .map((value) => tourDestinationLabel(value, i18n.language || 'en', t))
                .join(' · ')}
            </p>
            <h3 className="text-title font-bold leading-tight">{title}</h3>
          </div>
          <p className="text-13">
            {schedule ??
              t(
                guide
                  ? 'events.tour.guide'
                  : tour.tour_type === 'day_tour' || tour.tour_type === 'private_trip'
                    ? 'events.tour.onRequestSchedule'
                    : 'events.tour.datesPending',
              )}
            {tour.duration_days ? ` · ${t('events.tour.days', { count: tour.duration_days })}` : ''}
          </p>
          {tour.announced_month && (
            <p className="text-13 text-muted-foreground">{t('events.tour.datesPending')}</p>
          )}
          <p className="text-13 text-muted-foreground">
            {t(`events.tour.type.${tour.tour_type}`)}
            {!guide ? ` · ${t(`events.tour.audience.${tour.audience}`)}` : ''}
          </p>
          {tour.schedule_note && (
            <p className="whitespace-pre-line text-13 text-muted-foreground">
              {localizedField(
                tour.description ?? tour.schedule_note,
                tour.description_i18n,
                locale,
              )}
            </p>
          )}

          {warnings.length > 0 && (
            <p className="flex items-start gap-2 text-13 font-semibold">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {t('events.tour.legalRiskCountries', {
                countries: warnings
                  .map((item) => tourDestinationLabel(item.country.name, locale, t))
                  .join(', '),
              })}
            </p>
          )}
          <div className="mt-auto flex items-end justify-between gap-2 border-t border-border-hairline pt-4">
            <div>
              <p className="text-15 font-bold">
                {past
                  ? t('events.tour.completed')
                  : price
                    ? t('events.tour.priceFrom', { price })
                    : guide
                      ? t('events.tour.readGuide')
                      : t('events.tour.priceOnRequest')}
              </p>
              {!guide && !past && (
                <p className="mt-1 text-13 text-muted-foreground">
                  {t(`events.tour.status.${tour.booking_status}`)}
                </p>
              )}
            </div>
          </div>
        </div>
      </Card>
      <LocalizedLink
        to={`/events/tours/${tour.id}`}
        aria-label={title}
        className="absolute inset-0 rounded-container no-underline"
      />
    </CardHoverEffect>
  );
}
