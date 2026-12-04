import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { fetchStoryBySlug, type StoryDetail, type NewsStoryArticle } from '@/hooks/useNewsStories';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ArrowLeft, ArrowRight, Newspaper } from '@/components/icons';
import { format, isValid } from 'date-fns';
import { safeText } from '@/utils/safeDisplay';
import { decodeHtmlEntities } from '@/utils/htmlDecode';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Image } from '@/components/ui/Image';
import { ExternalImg } from '@/components/ui/ExternalImg';
import { resolveNewsImage } from '@/utils/resolveNewsImage';
import { StorySummaryEditor } from '@/components/news/StorySummaryEditor';
import {
  buildCoverage,
  countPublishers,
  coverageLabel,
  type CoverageItem,
} from '@/lib/newsCoverage';

const formatDate = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return isValid(d) ? format(d, 'PP') : null;
};

/** Thumbnail that removes itself when the image fails, instead of a broken-image glyph. */
function CoverageThumb({ src, prominent = false }: { src: string | null; prominent?: boolean }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source = resolveNewsImage({ imageUrl: src });
  if (!source || failedSource === source) return null;
  return (
    <ExternalImg
      loading="lazy"
      src={source}
      cfWidth={prominent ? 800 : 240}
      sizes={prominent ? '(min-width: 768px) 50vw, 100vw' : '120px'}
      alt=""
      width={prominent ? 800 : 120}
      height={prominent ? 450 : 80}
      onError={() => setFailedSource(source)}
      className={
        prominent
          ? 'aspect-[16/9] h-auto w-full object-cover'
          : 'aspect-[3/2] h-auto w-16 shrink-0 rounded-element object-cover sm:w-[120px]'
      }
    />
  );
}

/** Publisher · date, plus the relationships the metadata supports. */
function CoverageMeta({ item }: { item: CoverageItem<NewsStoryArticle> }) {
  const { t } = useTranslation();
  const date = formatDate(item.article.published_at);
  return (
    <div className="mt-2 flex flex-col gap-0.5 text-13 text-muted-foreground">
      <p className="m-0">
        {item.publisher && <span className="font-semibold text-foreground">{item.publisher}</span>}
        {item.publisher && date && ' · '}
        {date && <time dateTime={item.article.published_at ?? undefined}>{date}</time>}
      </p>
      {item.sameHeadlineAs && (
        <p className="m-0">
          {t('newsStory.sameHeadlineAs', 'Same headline as the earlier {{publisher}} report', {
            publisher: item.sameHeadlineAs,
          })}
        </p>
      )}
      {item.alsoListedBy.length > 0 && (
        <p className="m-0">
          {t('newsStory.alsoListedBy', 'Also listed by {{feeds}}', {
            feeds: item.alsoListedBy.join(', '),
          })}
        </p>
      )}
    </div>
  );
}

function LeadCard({
  item,
  label,
  reason,
}: {
  item: CoverageItem<NewsStoryArticle>;
  label: string;
  reason: string;
}) {
  return (
    <LocalizedLink
      to={`/news/${item.article.slug}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-panel bg-card text-card-foreground no-underline hover:bg-muted"
    >
      <CoverageThumb src={item.article.image_url} prominent />
      <div className="flex items-start gap-4 p-6 md:p-8">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-2xs font-bold uppercase tracking-label text-muted-foreground">
            {label}
          </p>
          <h3 className="mt-2 break-words font-sans text-title font-bold leading-snug">
            {safeText(decodeHtmlEntities(item.article.title))}
          </h3>
          <CoverageMeta item={item} />
          <p className="m-0 mt-2 text-13 text-muted-foreground">{reason}</p>
        </div>
        <ArrowRight size={18} className="shrink-0" aria-hidden="true" />
      </div>
    </LocalizedLink>
  );
}

export default function NewsStoryDetail() {
  const { t } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const [story, setStory] = useState<StoryDetail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setLoading(true);
    if (!slug) return;
    fetchStoryBySlug(slug).then((s) => {
      if (cancelled) return;
      setStory(s);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const coverage = useMemo(() => buildCoverage(story?.articles ?? []), [story]);

  const title = story ? safeText(decodeHtmlEntities(story.title)) : t('newsStory.story', 'Story');
  const label = coverageLabel(coverage.length, countPublishers(coverage));
  const labelText = t(label.key, label.defaultValue, {
    count: label.count,
    publishers: label.publishers,
  });
  useDetailMeta({
    status: loading ? 'loading' : !story ? 'notFound' : 'ready',
    notFoundTitle: t('newsStory.notFound', 'Story not found'),
    title,
    description: story?.summary || `${labelText}: ${title}`,
    canonicalPath: slug ? `/news/story/${slug}` : '/news',
    jsonLd: story
      ? {
          '@context': 'https://schema.org',
          '@type': 'NewsArticle',
          headline: title,
          datePublished: story.first_seen_at,
          dateModified: story.last_updated_at,
          url: `https://queer.guide/news/story/${slug}`,
        }
      : undefined,
  });

  if (loading)
    return (
      <PageContainer>
        <PageLoadingState count={1} />
      </PageContainer>
    );

  if (!story) {
    return (
      <PageContainer>
        <EmptyState
          icon={Newspaper}
          title={t('newsStory.notFound', 'Story not found')}
          description={t('newsStory.notFoundDesc', 'This story may have been removed.')}
          primaryAction={{
            label: t('newsDetail.backToNews', 'Back to News'),
            onClick: () => window.history.back(),
          }}
        />
      </PageContainer>
    );
  }

  // Chronological (oldest first). The first report is the reason to start
  // there; the newest is the latest development. Both reasons are facts the
  // reader can check, unlike an unexplained pick.
  const first = coverage[0];
  const latest = coverage.length > 1 ? coverage[coverage.length - 1] : null;
  const rest = coverage.slice(1, latest ? -1 : undefined);
  const firstDate = formatDate(first?.article.published_at);
  const latestDate = formatDate(latest?.article.published_at ?? story.last_updated_at);

  const heroArticle =
    story.articles.find(
      (article) =>
        article.id === story.hero_article_id && resolveNewsImage({ imageUrl: article.image_url }),
    ) ?? coverage.find((item) => resolveNewsImage({ imageUrl: item.article.image_url }))?.article;
  const heroSrc = resolveNewsImage({ imageUrl: heroArticle?.image_url });

  return (
    <PageContainer className="flex flex-col gap-4">
      <div
        data-news-story-hero=""
        className="grid overflow-hidden rounded-panel bg-track-green text-track-ring lg:has-[figure_img]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
      >
        <figure className="m-0 flex min-w-0 flex-col overflow-hidden bg-card not-has-[img]:hidden">
          <Image
            src={heroSrc}
            alt={title}
            aspect="card"
            frameClassName="lg:aspect-auto lg:min-h-80 lg:flex-1"
            className="lg:absolute lg:inset-0"
            sizes="(min-width: 1024px) 55vw, 100vw"
            fit="cover"
            imageRole="hero"
            rounded="none"
            priority
            collapseWhenMissing
            fallbackEntityType="news"
            fallbackKey={story.id}
          />
        </figure>
        <header className="flex min-w-0 flex-col gap-4 p-6 md:p-8">
          <LocalizedLink
            to="/news"
            className="inline-flex min-h-11 self-start items-center gap-2 text-13 text-inherit no-underline hover:underline"
          >
            <ArrowLeft size={14} aria-hidden="true" /> {t('newsDetail.backToNews', 'Back to News')}
          </LocalizedLink>

          <p className="m-0 text-2xs font-bold uppercase tracking-label text-inherit">
            {t('newsStory.eyebrow', 'News · Story')}
          </p>
          <h1 className="m-0 break-words text-balance font-display text-headline leading-tight md:text-display">
            {title}
          </h1>
          {story.summary && <p className="m-0 text-body-lg leading-relaxed">{story.summary}</p>}
          <StorySummaryEditor
            storyId={story.id}
            summary={story.summary}
            onSaved={(summary) => setStory({ ...story, summary })}
          />
          <p className="m-0 text-13 text-inherit">
            {labelText}
            {firstDate && (
              <>
                {' · '}
                {t('newsStory.firstReported', 'First reported {{date}}', { date: firstDate })}
              </>
            )}
            {latestDate && latestDate !== firstDate && (
              <>
                {' · '}
                {t('newsStory.latestUpdate', 'Latest {{date}}', { date: latestDate })}
              </>
            )}
          </p>
        </header>
      </div>

      {first ? (
        <section aria-labelledby="story-coverage" className="flex flex-col gap-4">
          <h2 id="story-coverage" className="m-0 font-sans text-title font-bold">
            {t('newsStory.coverage', 'Coverage')}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 [&>a:only-child]:col-span-full">
            <LeadCard
              item={first}
              label={t('newsStory.startHere', 'Start here')}
              reason={t('newsStory.startHereReason', 'The first report in this story.')}
            />
            {latest && (
              <LeadCard
                item={latest}
                label={t('newsStory.latestDevelopment', 'Latest development')}
                reason={t('newsStory.latestReason', 'The most recent report in this story.')}
              />
            )}
          </div>

          {rest.length > 0 && (
            <>
              <h3 className="m-0 mt-4 font-sans text-base font-bold">
                {t('newsStory.otherReports', 'Other reports, oldest first')}
              </h3>
              <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
                {rest.map((item, index) => (
                  <li
                    key={item.article.id}
                    className={
                      index === rest.length - 1 && rest.length % 2 === 1
                        ? 'md:col-span-2'
                        : undefined
                    }
                  >
                    <LocalizedLink
                      to={`/news/${item.article.slug}`}
                      className="flex items-start gap-4 rounded-panel bg-card p-6 text-card-foreground no-underline hover:bg-muted"
                    >
                      <CoverageThumb src={item.article.image_url} />
                      <div className="min-w-0">
                        <h4 className="break-words text-base font-semibold leading-snug">
                          {safeText(decodeHtmlEntities(item.article.title))}
                        </h4>
                        <CoverageMeta item={item} />
                      </div>
                    </LocalizedLink>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      ) : (
        <p className="m-0 text-muted-foreground">
          {t('newsStory.unavailable', 'Coverage is currently unavailable.')}
        </p>
      )}
    </PageContainer>
  );
}
