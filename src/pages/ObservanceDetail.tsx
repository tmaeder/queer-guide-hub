import { packPhotoGrid } from '@/components/ui/photoGrid';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import {
  KnowledgeCover,
  KnowledgePhoto,
  COVER_CONTENT,
} from '@/components/knowledge/KnowledgeSectionIntro';
import { OBSERVANCE_PHOTOS } from '@/config/knowledgeArticlePhotos';
import { KnowledgeBento } from '@/components/knowledge/KnowledgeBento';
import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageContainer } from '@/components/layout/PageContainer';
import { ArrowLeft, ArrowRight, ExternalLink } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { EventCard } from '@/components/events/EventCard';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { useMeta } from '@/hooks/useMeta';
import {
  useObservance,
  useObservanceDates,
  useObservanceEvents,
  useObservanceGatedCount,
} from '@/hooks/useObservances';
import { eventWindow, previousOccurrence, type ObservanceDateRow } from '@/lib/observanceWindow';
import {
  ObservanceEventsMap,
  ObservanceNews,
  ObservancePastYears,
} from '@/components/observances/ObservanceHubExtras';

type ObservanceEvents = NonNullable<ReturnType<typeof useObservanceEvents>['data']>;

function formatDate(iso: string, lang: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function dateLine(row: ObservanceDateRow, kind: 'day' | 'month', lang: string) {
  if (kind === 'month') {
    return new Date(`${row.starts}T12:00:00Z`).toLocaleDateString(lang, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return formatDate(row.starts, lang);
}

// ponytail: client UTC date vs the DB's current_date; can be a day off near midnight far from UTC.
function daysUntil(iso: string) {
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
  return Math.round((new Date(`${iso}T00:00:00Z`).getTime() - today) / 86_400_000);
}

// events.country holds ISO2 codes; show the region name, fall back to the raw value.
function countryLabel(key: string, lang: string) {
  if (!/^[A-Z]{2}$/.test(key)) return key;
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(key) ?? key;
  } catch {
    return key;
  }
}

function EventsByCountry({ events }: { events: ObservanceEvents }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const byCountry = useMemo(() => {
    const groups = new Map<string, ObservanceEvents>();
    for (const e of events) {
      const key = e.country || t('observances.unknownCountry', 'Location not listed');
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [events, t]);

  return (
    <>
      {byCountry.map(([country, list]) => (
        <section key={country} className="mt-8">
          <h3 className="text-title font-bold">{countryLabel(country, lang)}</h3>
          <div
            ref={packPhotoGrid}
            className="mt-4 grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {list.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function GatedNotice({ count, visible }: { count: number; visible: number }) {
  const { t } = useTranslation();
  return (
    <p className="mt-2 text-15">
      <LocalizedLink to="/auth">
        {visible === 0
          ? t('observances.gatedOnly', 'Sign in to see {{count}} events.', { count })
          : t('observances.gated', 'Sign in to see {{count}} more events.', { count })}
      </LocalizedLink>
    </p>
  );
}

export default function ObservanceDetail() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { data: obs, isLoading, isError, refetch } = useObservance(slug);
  const {
    data: rawDates = [],
    isLoading: datesLoading,
    isError: datesError,
  } = useObservanceDates(obs?.id);
  const dates = useMemo(
    () => [...rawDates].sort((a, b) => a.starts.localeCompare(b.starts)),
    [rawDates],
  );
  const win = useMemo(
    () => (obs ? eventWindow(dates, obs.window_days_before, obs.window_days_after) : null),
    [obs, dates],
  );
  const prevDates = useMemo(() => previousOccurrence(dates), [dates]);
  const prevWin = useMemo(
    () =>
      obs ? eventWindow(prevDates, obs.window_days_before + 7, obs.window_days_after + 7) : null,
    [obs, prevDates],
  );
  const {
    data: events = [],
    isLoading: eventsLoading,
    isError: eventsError,
  } = useObservanceEvents(obs?.id, win);
  const { data: rawPrevEvents = [], isError: prevError } = useObservanceEvents(obs?.id, prevWin);
  // Signed-in users already see every event, so the gated count is only for anon.
  const { data: gated = 0 } = useObservanceGatedCount(obs?.id, user ? null : win);
  const { data: prevGated = 0 } = useObservanceGatedCount(obs?.id, user ? null : prevWin);
  const prevEvents = useMemo(() => {
    const seen = new Set(events.map((e) => e.id));
    return rawPrevEvents.filter((e) => !seen.has(e.id));
  }, [events, rawPrevEvents]);

  useMeta({
    title: obs?.name,
    description: obs?.summary,
    noIndex: !isLoading && !isError && !obs,
  });

  if (isLoading) {
    return (
      <PageContainer>
        <Skeleton className="h-12 w-2/3" />
      </PageContainer>
    );
  }
  if (isError) {
    return (
      <PageContainer>
        <p role="alert">
          {t('observances.guide.loadFailed', 'This guide could not be loaded right now.')}
        </p>
        <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
          {t('observances.calendar.retry', 'Try again')}
        </Button>
      </PageContainer>
    );
  }
  if (!obs) {
    return (
      <PageContainer>
        <h1 className="mt-2 font-display text-headline leading-tight md:text-display">
          {t('observances.notFound', 'Observance not found')}
        </h1>
      </PageContainer>
    );
  }

  const primary = dates[0];
  const year = primary?.starts.slice(0, 4) ?? String(new Date().getUTCFullYear());
  const prevYear = prevDates[0]?.starts.slice(0, 4) ?? String(Number(year) - 1);
  const lang = i18n.language || 'en';
  const until = primary ? daysUntil(primary.starts) : null;
  const sources = (obs.sources ?? []).filter(
    (source) => !source.unverifiable && /^https:\/\//.test(source.url) && URL.canParse(source.url),
  );

  const photo = Object.hasOwn(OBSERVANCE_PHOTOS, obs.slug)
    ? OBSERVANCE_PHOTOS[obs.slug]
    : undefined;
  const heading = (
    <>
      <h1 className="font-display text-headline leading-tight md:text-display text-balance">
        {obs.name}
      </h1>
      <p className="mt-6 max-w-reading text-body-lg leading-relaxed">{obs.summary}</p>
      <nav
        aria-label={t('observances.guide.sections', 'On this page')}
        className="mt-6 flex flex-wrap gap-x-6 gap-y-2"
      >
        {(obs.body || obs.founded_milestone) && (
          <a href="#obs-about" className="inline-flex min-h-11 items-center text-15 font-semibold">
            {t('observances.guide.meaning', 'Meaning and history')}
          </a>
        )}
        <a href="#obs-events" className="inline-flex min-h-11 items-center text-15 font-semibold">
          {t('observances.guide.events', 'Events and gatherings')}
        </a>
      </nav>
    </>
  );

  return (
    <div className="knowledge-observance">
      <KnowledgeHeader section="days" compact intro={<></>} />
      <PageContainer as="header" className="pb-4 md:pb-4">
        <LocalizedLink
          to="/days"
          className="mb-2 inline-flex min-h-11 items-center gap-2 text-15 font-semibold"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('observances.guide.back', 'All awareness days')}
        </LocalizedLink>
        {!photo || obs.tone === 'memorial' ? (
          <div className="knowledge-article-introduction grid min-w-0 items-center gap-6 p-4 md:p-8 md:has-[figure]:grid-cols-[1fr_18rem]">
            <div>{heading}</div>
            {photo && (
              <div className="max-w-sm">
                <KnowledgePhoto photo={photo} priority onColor />
              </div>
            )}
          </div>
        ) : (
          <KnowledgeCover cover={photo}>
            <div className={COVER_CONTENT}>{heading}</div>
          </KnowledgeCover>
        )}
        <aside
          className="knowledge-bento-panel knowledge-observance-date"
          aria-label={t('observances.guide.dates', 'Dates and observance')}
        >
          <p className="m-0 text-13 font-semibold">
            {obs.tone === 'memorial'
              ? t('observances.kind.memorial', 'Day of remembrance')
              : t(
                  `observances.kind.${obs.kind}`,
                  obs.kind === 'day' ? 'Awareness day' : 'Awareness month',
                )}
          </p>
          {datesLoading ? (
            <Skeleton className="mt-4 h-12 w-full" />
          ) : datesError ? (
            <p className="mt-4 text-15">
              {t(
                'observances.guide.datesFailed',
                'Dates could not be loaded. Try refreshing this page.',
              )}
            </p>
          ) : dates.length > 0 ? (
            <ul className="m-0 mt-4 list-none space-y-4 p-0">
              {dates.map((d) => (
                <li key={d.country_id ?? 'global'}>
                  {d.country_name && (
                    <span className="mb-1 block text-13 text-muted-foreground">
                      {d.country_name}
                    </span>
                  )}
                  <time dateTime={d.starts} className="block text-15 font-bold">
                    {dateLine(d, obs.kind, lang)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-15">
              {t('observances.guide.noDates', 'The next date has not been listed yet.')}
            </p>
          )}
          {obs.tone !== 'memorial' && until !== null && until > 0 && (
            <p className="mt-4 text-13 text-muted-foreground">
              {t('observances.inDays', 'in {{count}} days', { count: until })}
            </p>
          )}
          {obs.tone === 'memorial' && (
            <p className="mt-6 text-15">
              <LocalizedLink to="/help">
                {t('observances.support', 'Need support? Crisis and support lines')}
              </LocalizedLink>
            </p>
          )}
        </aside>
      </PageContainer>

      <PageContainer flush className="knowledge-observance-body-frame">
        <KnowledgeBento>
          <PageContainer
            as="section"
            flush
            data-bento-group=""
            className="knowledge-bento-lead pb-4"
            aria-labelledby="obs-about"
          >
            <div className="min-w-0 knowledge-bento-panel knowledge-bento-wide">
              <h2 id="obs-about" className="scroll-mt-36 font-display text-headline">
                {t('observances.guide.meaning', 'Meaning and history')}
              </h2>
              {obs.body ? (
                <div className="mt-6 max-w-reading space-y-6 text-body-lg leading-relaxed">
                  {obs.body.split(/\n\s*\n/).map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                </div>
              ) : (
                <p className="mt-4 max-w-reading text-15 leading-relaxed text-muted-foreground">
                  {t(
                    'observances.guide.noBackground',
                    'Explore the linked history and community resources to learn more about this observance.',
                  )}
                </p>
              )}
              {obs.founded_milestone && (
                <LocalizedLink
                  to={`/history/${obs.founded_milestone.slug}`}
                  className="mt-6 inline-flex min-h-11 items-center gap-2 font-semibold"
                >
                  {obs.founded_milestone.date.slice(0, 4)} · {obs.founded_milestone.title}
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </LocalizedLink>
              )}
            </div>
            <aside
              className="knowledge-bento-rail"
              aria-label={t('observances.guide.resources', 'Related reading and sources')}
            >
              <div className="knowledge-bento-panel">
                <h3 className="text-title font-bold">
                  {t('observances.guide.explore', 'Explore the connections')}
                </h3>
                <ul className="m-0 mt-4 list-none p-0 text-15">
                  {obs.tag && (
                    <li>
                      <LocalizedLink
                        to={`/tags/${obs.tag.slug}`}
                        className="flex min-h-11 items-center justify-between gap-4 no-underline hover:underline hover:underline-offset-4"
                      >
                        {obs.tag.name}
                        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                      </LocalizedLink>
                    </li>
                  )}
                  <li>
                    <LocalizedLink
                      to="/history"
                      className="flex min-h-11 items-center justify-between gap-4 no-underline hover:underline hover:underline-offset-4"
                    >
                      {t('observances.calendar.history', 'Queer history')}
                      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                    </LocalizedLink>
                  </li>
                  <li>
                    <LocalizedLink
                      to="/organizations"
                      className="flex min-h-11 items-center justify-between gap-4 no-underline hover:underline hover:underline-offset-4"
                    >
                      {t('observances.guide.organizations', 'Community organisations')}
                      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                    </LocalizedLink>
                  </li>
                  <li>
                    <LocalizedLink
                      to="/days"
                      className="flex min-h-11 items-center justify-between gap-4 no-underline hover:underline hover:underline-offset-4"
                    >
                      {t('observances.guide.calendar', 'Awareness calendar')}
                      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                    </LocalizedLink>
                  </li>
                </ul>
              </div>
              {sources.length > 0 && (
                <div className="knowledge-article-sources">
                  <h3 className="text-title font-bold">
                    {t('observances.guide.sources', 'Sources and further reading')}
                  </h3>
                  <ul className="m-0 mt-4 list-none space-y-1 p-0 text-15">
                    {sources.map((source) => (
                      <li key={source.url}>
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-2 break-words no-underline hover:underline hover:underline-offset-4"
                        >
                          {source.label || new URL(source.url).hostname.replace(/^www\./, '')}
                          <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                          <span className="sr-only">
                            {t('observances.guide.newTab', '(opens in a new tab)')}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          </PageContainer>

          <PageContainer
            as="section"
            flush
            data-bento-group=""
            className="pb-4"
            aria-labelledby="obs-events"
          >
            <div className="knowledge-bento-panel knowledge-bento-full">
              <h2 id="obs-events" className="scroll-mt-36 font-display text-headline">
                {t('observances.thisYear', '{{year}} events', { year })}
              </h2>
              <LocalizedLink
                to={`/events?observance=${obs.slug}`}
                className="mt-2 inline-flex min-h-11 items-center gap-2 text-15 font-semibold"
              >
                {t('observances.guide.browseEvents', 'Browse linked events')}
                <ArrowRight className="size-4" aria-hidden="true" />
              </LocalizedLink>
              {!user && gated > 0 && <GatedNotice count={gated} visible={events.length} />}
              {eventsError || datesError ? (
                <p className="mt-4">{t('observances.loadError', 'Could not load events.')}</p>
              ) : datesLoading || eventsLoading ? (
                <Skeleton className="mt-6 h-40 w-full" />
              ) : events.length === 0 ? (
                <p className="mt-4">
                  {t('observances.empty', 'No events listed for {{year}} yet.', { year })}{' '}
                  <LocalizedLink to="/submit/event">
                    {t('observances.submit', 'Submit an event')}
                  </LocalizedLink>
                </p>
              ) : (
                <>
                  <ObservanceEventsMap events={events} />
                  <EventsByCountry events={events} />
                </>
              )}
            </div>
          </PageContainer>

          {!prevError && (prevEvents.length > 0 || (!user && prevGated > 0)) && (
            <PageContainer
              as="section"
              flush
              data-bento-group=""
              className="pb-4"
              aria-labelledby="obs-last-time"
            >
              <div className="knowledge-bento-panel knowledge-bento-full">
                <h2 id="obs-last-time" className="text-headline">
                  {t('observances.lastTime', '{{year}} events', { year: prevYear })}
                </h2>
                {!user && prevGated > 0 && (
                  <GatedNotice count={prevGated} visible={prevEvents.length} />
                )}
                <EventsByCountry events={prevEvents} />
              </div>
            </PageContainer>
          )}

          <ObservanceNews observanceId={obs.id} />
          <ObservancePastYears observanceId={obs.id} beforeYear={Number(year)} />
        </KnowledgeBento>
      </PageContainer>
    </div>
  );
}
