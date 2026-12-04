import {
  KnowledgeSectionIntro,
  KnowledgeSectionLinks,
} from '@/components/knowledge/KnowledgeSectionIntro';
import { KNOWLEDGE_SECTION_PHOTOS } from '@/config/knowledgeEditorial';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from '@/components/icons';
import { PageContainer } from '@/components/layout/PageContainer';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { useMeta } from '@/hooks/useMeta';
import { useObservancesIndex, type ObservanceIndexRow } from '@/hooks/useObservanceIndex';
import { observanceDatesText, observanceMonths } from '@/lib/observanceView';

function DayRow({
  row,
  lang,
  featured = false,
}: {
  row: ObservanceIndexRow;
  lang: string;
  featured?: boolean;
}) {
  const { t } = useTranslation();
  const date = new Date(`${row.starts}T12:00:00Z`);
  const detailColor = featured ? 'text-track-ring' : 'text-muted-foreground';
  return (
    <li className="min-w-0">
      <LocalizedLink
        to={`/days/${row.slug}`}
        className={`group flex h-full gap-4 rounded-panel p-4 no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sm:gap-6 sm:p-6 ${featured ? 'knowledge-overview-tile bg-track-green text-track-ring hover:bg-track-green/80' : 'bg-card hover:bg-surface-container-high'}`}
        aria-label={row.name}
      >
        <time
          dateTime={row.starts}
          className="flex w-14 shrink-0 flex-col items-center pt-1 tabular-nums sm:w-16"
        >
          <span className="text-13 font-bold uppercase">
            {date.toLocaleDateString(lang, { month: 'short', timeZone: 'UTC' })}
          </span>
          {row.kind === 'day' && (
            <span className="font-display text-headline leading-tight">{date.getUTCDate()}</span>
          )}
          <span className={`mt-1 text-13 ${detailColor}`}>{date.getUTCFullYear()}</span>
        </time>
        <span className="min-w-0 flex-1">
          <span className={`block text-13 ${detailColor}`}>
            {row.tone === 'memorial'
              ? t('observances.kind.memorial', 'Day of remembrance')
              : row.kind === 'month'
                ? t('observances.kind.month', 'Awareness month')
                : row.tone === 'celebration'
                  ? t('observances.calendar.visibility', 'Visibility and community')
                  : t('observances.kind.day', 'Awareness day')}
          </span>
          <span className="mt-1 block text-title font-bold leading-snug group-hover:underline group-hover:underline-offset-4">
            {row.name}
          </span>
          <span className={`mt-2 block max-w-reading text-15 leading-relaxed ${detailColor}`}>
            {row.summary}
          </span>
          <span className="mt-4 block text-13 font-semibold">{observanceDatesText(row, lang)}</span>
          {featured && row.linked_count > 0 && (
            <span className={`mt-2 block text-13 ${detailColor}`}>
              {t('observances.index.count', '{{count}} events listed for {{year}}', {
                count: row.linked_count,
                year: row.starts.slice(0, 4),
              })}
            </span>
          )}
        </span>
        <ArrowRight aria-hidden="true" className="mt-2 hidden size-5 shrink-0 sm:block" />
      </LocalizedLink>
    </li>
  );
}

export default function Observances() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { data = [], isLoading, isError, refetch } = useObservancesIndex();
  const months = observanceMonths(data);
  const monthLabel = (month: number, short = false) =>
    new Date(Date.UTC(2026, month - 1, 1)).toLocaleDateString(lang, {
      month: short ? 'short' : 'long',
      timeZone: 'UTC',
    });

  useMeta({
    title: t('observances.index.metaTitle', 'LGBTQ+ Awareness Days and Observances'),
    description: t(
      'observances.calendar.metaDescription',
      'Explore LGBTQ+ awareness days and months: what they mean, their history, regional dates and ways to take part.',
    ),
    canonicalPath: '/days',
  });

  return (
    <>
      <KnowledgeHeader
        section="days"
        intro={
          <KnowledgeSectionIntro
            title={t('observances.index.title', 'Awareness days and observances')}
            introduction={t(
              'observances.calendar.intro',
              'Days to be seen, days to remember, and moments to stand together. Explore what each one means, where it began, and how communities mark it today.',
            )}
            photo={KNOWLEDGE_SECTION_PHOTOS.days}
            primary={{
              to: '#observances-calendar',
              label: t('knowledge.editorial.days.calendar', 'Explore the calendar'),
            }}
            secondary={{
              to: '#days-explore',
              label: t('knowledge.editorial.keepExploring', 'Keep exploring'),
            }}
          />
        }
      />
      <PageContainer className="space-y-8">
        <KnowledgeSectionLinks
          links={[
            {
              to: '#observances-calendar',
              label: t('knowledge.editorial.days.calendar', 'Explore the calendar'),
            },
            {
              to: '#days-explore',
              label: t('knowledge.editorial.keepExploring', 'Keep exploring'),
            },
            { to: '/events', label: t('knowledge.links.events', 'Events') },
          ]}
        />
        <div id="observances-calendar" className="scroll-mt-24" />
        <p className="max-w-reading text-15 leading-relaxed text-muted-foreground">
          {t(
            'observances.calendar.regionalNote',
            'Some dates vary by country. The calendar shows each regional observance; follow a day for its next dates, history and linked events.',
          )}
        </p>

        {isLoading && (
          <div
            className="flex justify-center py-12"
            role="status"
            aria-label={t('observances.calendar.loading', 'Loading awareness days')}
          >
            <TrackLoader />
          </div>
        )}
        {isError && (
          <div className="mt-8" role="alert">
            <p>{t('observances.index.loadFailed', 'This list could not be loaded right now.')}</p>
            <Button variant="outline" onClick={() => void refetch()} className="mt-4">
              {t('observances.calendar.retry', 'Try again')}
            </Button>
          </div>
        )}
        {!isLoading && !isError && data.length === 0 && (
          <p className="mt-8">
            {t('observances.calendar.empty', 'No awareness days are listed yet.')}
          </p>
        )}

        {!isError && data.length > 0 && (
          <>
            <section aria-labelledby="days-next" className="mt-10 md:mt-12">
              <h2 id="days-next" className="font-display text-headline">
                {t('observances.index.next', 'Next up')}
              </h2>
              <p className="mt-2 text-15 text-muted-foreground">
                {t(
                  'observances.calendar.nextHint',
                  'Current and upcoming observances, soonest first.',
                )}
              </p>
              <ul className="m-0 mt-6 grid list-none gap-4 p-0 xl:grid-cols-3">
                {data.slice(0, 3).map((row) => (
                  <DayRow key={row.id} row={row} lang={lang} featured />
                ))}
              </ul>
            </section>
            <section aria-labelledby="days-calendar" className="mt-12 md:mt-16">
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <h2 id="days-calendar" className="font-display text-headline">
                  {t('observances.calendar.title', 'Through the year')}
                </h2>
                <span className="text-13 text-muted-foreground">
                  {t('observances.calendar.count', '{{count}} observances', { count: data.length })}
                </span>
              </div>
              <nav
                aria-label={t('observances.calendar.months', 'Jump to a month')}
                className="mt-6"
              >
                <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <li key={month}>
                      {months.some((group) => group.month === month) ? (
                        <a
                          href={`#days-month-${month}`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-element bg-surface-container px-4 text-15 font-semibold no-underline hover:bg-foreground hover:text-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                        >
                          {monthLabel(month, true)}
                        </a>
                      ) : (
                        <span className="flex min-h-11 min-w-11 items-center justify-center px-4 text-15 text-muted-foreground">
                          {monthLabel(month, true)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="mt-8 space-y-10 md:space-y-12">
                {months.map(({ month, rows }) => (
                  <section
                    key={month}
                    id={`days-month-${month}`}
                    aria-labelledby={`days-month-heading-${month}`}
                    className="grid scroll-mt-36 items-start gap-4 md:grid-cols-[10rem_minmax(0,1fr)]"
                  >
                    <h3
                      id={`days-month-heading-${month}`}
                      className="rounded-panel bg-track-yellow p-4 text-title font-bold text-track-ring"
                    >
                      {monthLabel(month)}
                    </h3>
                    <ul className="m-0 min-w-0 list-none space-y-2 p-0">
                      {rows.map((row) => (
                        <DayRow key={row.id} row={row} lang={lang} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </section>
          </>
        )}
        <aside
          className="knowledge-overview-tile mt-12 rounded-panel bg-track-blue p-4 text-track-ring md:mt-16 md:p-8"
          aria-labelledby="days-explore"
        >
          <h2 id="days-explore" className="text-title font-bold">
            {t('observances.calendar.explore', 'Keep exploring queer life')}
          </h2>
          <p className="mt-2 max-w-reading text-15 leading-relaxed">
            {t(
              'observances.calendar.exploreHint',
              'Follow the stories behind the dates, find a community event, or share one you are organising.',
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
            <LocalizedLink
              to="/history"
              className="inline-flex min-h-11 items-center gap-2 font-semibold"
            >
              {t('observances.calendar.history', 'Queer history')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </LocalizedLink>
            <LocalizedLink
              to="/events"
              className="inline-flex min-h-11 items-center gap-2 font-semibold"
            >
              {t('observances.calendar.events', 'Find events')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </LocalizedLink>
            <LocalizedLink
              to="/submit/event"
              className="inline-flex min-h-11 items-center gap-2 font-semibold"
            >
              {t('observances.submit', 'Submit an event')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </LocalizedLink>
          </div>
        </aside>
      </PageContainer>
    </>
  );
}
