import { useTranslation } from 'react-i18next';
import { TourPhotoCredit } from '@/components/events/TourPhoto';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { Card } from '@/components/ui/card';
import { Image } from '@/components/ui/Image';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ShieldAlert, Ship } from '@/components/icons';
import { formatSailingDates, type CruiseListItem } from '@/lib/cruise';

/**
 * One sailing in the /events/cruises list. Facts are labelled fields, not
 * prose, so they stay filterable and readable at a glance. The whole card is
 * a link through an overlay sibling (never a wrapping <a>).
 *
 * `past`: the sailing has ended (the archive). Price and booking status
 * describe nothing a reader can act on, so the card says "Sailed" instead.
 */
/** Other departures shown as links before the rest collapse into "+N". */
const MAX_DATE_LINKS = 6;

export function CruiseCard({ cruise, past = false }: { cruise: CruiseListItem; past?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const route =
    cruise.route.length > 0
      ? cruise.route.join(' → ')
      : [cruise.departure_city, cruise.return_city].filter(Boolean).join(' → ');
  const price =
    cruise.price_min != null && cruise.currency
      ? new Intl.NumberFormat(lang, {
          style: 'currency',
          currency: cruise.currency,
          maximumFractionDigits: 0,
        }).format(cruise.price_min)
      : null;
  const soldOut = cruise.booking_status === 'sold_out' || cruise.booking_status === 'waitlist';
  const moreDates = cruise.more_dates ?? [];
  const dateFmt = new Intl.DateTimeFormat(lang, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <CardHoverEffect>
      <Card hoverable="group" className="flex h-full flex-col overflow-hidden">
        <figure>
          <Image
            backdrop
            src={cruise.image ?? undefined}
            alt={cruise.title}
            aspect="card"
            imageRole="cover"
            fallbackEntityType="event"
            fallbackIcon={Ship}
            fallbackKey={cruise.event_id}
          />
          {cruise.image && cruise.image_metadata && (
            <figcaption className="px-4 pt-2">
              <TourPhotoCredit metadata={cruise.image_metadata} />
            </figcaption>
          )}
        </figure>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <p className="text-2xs uppercase tracking-wide text-muted-foreground">
            {formatSailingDates(cruise.start_date, cruise.end_date, lang)}
            {cruise.nights
              ? ` · ${t('events.cruise.nightsShort', '{{n}} nights', { n: cruise.nights })}`
              : ''}
          </p>
          <h3 className="text-title font-bold leading-tight">{cruise.title}</h3>
          {(cruise.ship_name || cruise.organization) && (
            <p className="text-13 text-muted-foreground">
              {[cruise.ship_name, cruise.organization?.name].filter(Boolean).join(' · ')}
            </p>
          )}
          {route && <p className="text-13">{route}</p>}
          <p className="text-13 text-muted-foreground">
            {t(`events.cruise.sailingType.${cruise.sailing_type}`)} ·{' '}
            {t(`events.cruise.crowd.${cruise.crowd}`)}
          </p>
          {moreDates.length > 0 && (
            // Links sit above the card's overlay link (z-10) so each date
            // opens its own departure.
            <div className="relative z-10 text-13">
              <p className="text-muted-foreground">
                {past
                  ? t('events.cruise.moreDatesPast', 'Also sailed: {{n}}', {
                      n: moreDates.length,
                    })
                  : t('events.cruise.moreDates', 'More dates: {{n}}', { n: moreDates.length })}
              </p>
              <ul className="flex flex-wrap gap-x-2">
                {moreDates.slice(0, MAX_DATE_LINKS).map((d) => (
                  <li key={d.slug}>
                    <LocalizedLink to={`/events/${d.slug}`}>
                      {dateFmt.format(new Date(d.start_date))}
                    </LocalizedLink>
                  </li>
                ))}
                {moreDates.length > MAX_DATE_LINKS && (
                  <li className="text-muted-foreground">
                    {t('events.cruise.moreDatesRest', '+{{n}} more', {
                      n: moreDates.length - MAX_DATE_LINKS,
                    })}
                  </li>
                )}
              </ul>
            </div>
          )}
          {cruise.high_risk_ports > 0 && (
            <p className="inline-flex items-center gap-1 text-13 font-semibold">
              <ShieldAlert className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
              {t('events.cruise.riskPorts', 'Ports with legal risk: {{n}}', {
                n: cruise.high_risk_ports,
              })}
            </p>
          )}
          {past ? (
            <p className="mt-auto pt-2 text-13 text-muted-foreground">
              {t('events.cruise.sailed', 'Sailed')}
            </p>
          ) : (
            <div className="mt-auto flex items-baseline justify-between gap-2 pt-2">
              <span className="text-15 font-bold">
                {price ? t('events.cruise.priceFrom', 'From {{price}}', { price }) : ''}
              </span>
              <span className={soldOut ? 'text-13 font-semibold' : 'text-13 text-muted-foreground'}>
                {t(`events.cruise.status.${cruise.booking_status}`)}
              </span>
            </div>
          )}
        </div>
      </Card>
      <LocalizedLink
        to={`/events/${cruise.slug}`}
        aria-label={cruise.title}
        className="absolute inset-0 rounded-container no-underline"
      />
    </CardHoverEffect>
  );
}
