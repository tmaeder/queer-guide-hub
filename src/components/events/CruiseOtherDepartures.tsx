import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { formatSailingDates, type CruiseDeparture } from '@/lib/cruise';

/**
 * The same trip's other upcoming departures on a sailing's detail page, one
 * row per date with its booking status. Renders nothing when there are none,
 * so the section stays hidden for a one-off sailing.
 */
export function CruiseOtherDepartures({ departures }: { departures: CruiseDeparture[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  if (departures.length === 0) return null;
  return (
    <ul className="divide-y divide-border">
      {departures.map((d) => {
        const soldOut = d.booking_status === 'sold_out' || d.booking_status === 'waitlist';
        return (
          <li key={d.slug} className="flex items-baseline justify-between gap-4 py-2">
            <LocalizedLink to={`/events/${d.slug}`}>
              {formatSailingDates(d.start_date, d.end_date, lang)}
            </LocalizedLink>
            <span className={soldOut ? 'text-13 font-semibold' : 'text-13 text-muted-foreground'}>
              {t(`events.cruise.status.${d.booking_status}`)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
