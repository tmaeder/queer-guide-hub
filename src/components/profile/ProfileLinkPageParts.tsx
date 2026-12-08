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
      <h2 id="featured-events" className="text-title font-bold">
        {t('profile.featuredEvents', 'Events')}
      </h2>
      <ul className="flex flex-col gap-2">
        {events.data.map((event) => (
          <li key={event.id}>
            <LocalizedLink
              to={`/events/${event.slug}`}
              className="flex items-center gap-2 rounded-element bg-card px-4 py-2 no-underline shadow-soft hover:bg-muted"
            >
              <Calendar size={16} aria-hidden="true" />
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
  return (
    <section
      className="flex flex-col gap-2 rounded-container bg-card p-6 shadow-soft"
      aria-labelledby="profile-stats"
    >
      <h2 id="profile-stats" className="text-title font-bold">
        {t('profile.stats.title', 'Last 30 days')}
      </h2>
      <p className="text-13 text-muted-foreground">
        {t('profile.stats.note', 'Only you see this. Your own visits are not counted.')}
      </p>
      <dl className="flex flex-wrap gap-6">
        <div>
          <dt className="text-13 text-muted-foreground">
            {t('profile.stats.views', 'Profile views')}
          </dt>
          <dd className="font-display text-headline">{views}</dd>
        </div>
        <div>
          <dt className="text-13 text-muted-foreground">{t('profile.stats.scans', 'QR scans')}</dt>
          <dd className="font-display text-headline">{qr_scans ?? 0}</dd>
        </div>
        <div>
          <dt className="text-13 text-muted-foreground">
            {t('profile.stats.clicks', 'Link clicks')}
          </dt>
          <dd className="font-display text-headline">{link_clicks}</dd>
        </div>
      </dl>
      {links.length > 0 && (
        <ul className="flex flex-col gap-1 text-13">
          {links.slice(0, 5).map((link) => (
            <li key={link.url} className="flex justify-between gap-4">
              <span className="truncate">{link.url.replace(/^https?:\/\/(www\.)?/, '')}</span>
              <span className="font-bold">{link.clicks}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
