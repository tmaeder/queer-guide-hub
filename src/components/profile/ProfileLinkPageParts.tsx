import { useTranslation } from 'react-i18next';
import { Calendar } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useFeaturedEvents, useProfileStats } from '@/hooks/useProfilePage';

/** Events the member chose to show on their profile and public page. */
export function FeaturedEventsList({ ids }: { ids: string[] | undefined }) {
  const { t } = useTranslation();
  const events = useFeaturedEvents(ids);
  if (!events.data?.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="featured-events">
      <h2 id="featured-events" className="font-sans text-title font-bold">
        {t('profile.featuredEvents', 'Events')}
      </h2>
      <ul className="flex flex-col gap-2">
        {events.data.map((event) => (
          <li key={event.id}>
            <LocalizedLink
              to={`/events/${event.slug}`}
              className="card-lift flex items-center gap-4 rounded-container bg-card px-4 py-4 no-underline shadow-soft"
            >
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted"
              >
                <Calendar size={18} aria-hidden="true" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-bold text-foreground">{event.title}</span>
                <span className="text-13 text-muted-foreground">
                  {[
                    event.start_date &&
                      new Date(event.start_date).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      }),
                    event.city,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </LocalizedLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Owner-only: how often the profile was opened and which links were clicked. */
export function ProfileStatsCard() {
  const { t } = useTranslation();
  const stats = useProfileStats(true);
  if (!stats.data) return null;
  const { views, qr_scans, link_clicks, links } = stats.data;
  const figures: [string, number][] = [
    [t('profile.stats.views', 'Profile views'), views],
    [t('profile.stats.scans', 'QR scans'), qr_scans ?? 0],
    [t('profile.stats.clicks', 'Link clicks'), link_clicks],
  ];
  return (
    <section
      className="flex flex-col gap-4 rounded-container bg-muted p-4"
      aria-labelledby="profile-stats"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="profile-stats" className="font-sans text-15 font-bold">
          {t('profile.stats.title', 'Last 30 days')}
        </h2>
        <p className="text-13 text-muted-foreground">
          {t('profile.stats.note', 'Only you see this. Your own visits are not counted.')}
        </p>
      </div>
      <dl className="m-0 grid grid-cols-3 gap-2">
        {figures.map(([label, value]) => (
          <div key={label} className="flex flex-col rounded-element bg-card px-4 py-2">
            <dt className="order-2 text-13 text-muted-foreground">{label}</dt>
            <dd className="order-1 m-0 font-display text-headline leading-tight tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {links.length > 0 && (
        <details className="text-13">
          <summary className="cursor-pointer font-bold">
            {t('profile.stats.topLinks', 'Most-clicked links')}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {links.slice(0, 5).map((link) => (
              <li key={link.url} className="flex justify-between gap-4">
                <span className="truncate">{link.url.replace(/^https?:\/\/(www\.)?/, '')}</span>
                <span className="font-bold tabular-nums">{link.clicks}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
