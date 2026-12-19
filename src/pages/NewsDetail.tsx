import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useParams } from 'react-router';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useSlugRedirect } from '@/hooks/useSlugRedirect';
import { PodcastPlayer } from '@/components/news/PodcastPlayer';
import { PodcastEpisodeText } from '@/components/news/PodcastEpisodeText';
import { PodcastTranscriptLinks } from '@/components/news/PodcastTranscriptLinks';
import { podcastEpisodeJsonLd } from '@/lib/podcastJsonLd';
import { MilestonesForEntity } from '@/components/discovery/MilestonesForEntity';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, Calendar, User, BookOpen } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { ShareMenu } from '@/components/share/ShareMenu';
import { DetailActionBar } from '@/components/transit/DetailActionBar';
import { Badge } from '@/components/ui/badge';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { Image } from '@/components/ui/Image';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { ReportButton } from '@/components/moderation/ReportButton';
import { estimateReadingTime } from '@/lib/share';
import { supabase } from '@/integrations/supabase/client';
import { fetchNewsCategories } from '@/hooks/usePageFetchers';
import {
  cleanTitle,
  cleanAuthor,
  cleanExcerpt,
  cleanContent,
  boundArticleBody,
} from '@/utils/htmlDecode';
import { resolveImageUrl } from '@/utils/resolveImageUrl';
import { useEntityImageAssets } from '@/hooks/useEntityImageAssets';
import { format } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { Editable } from '@/components/admin/inline/Editable';
import { useUserNewsReads } from '@/hooks/useUserNewsReads';
import { localizedNewsTitle } from '@/lib/newsTitle';
import { ContentLangBadge } from '@/components/i18n/ContentLangBadge';
import { ReadingProgressBar } from '@/components/news/editorial/ReadingProgressBar';
import { useAdminEditMode } from '@/hooks/useAdminEditMode';
import { EditorsPickToggle } from '@/components/admin/news/EditorsPickToggle';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { useNewsSourceProfile } from '@/hooks/useNewsSourceProfile';

import {
  loadNewsDetail,
  extractDek,
  bodyRepeatsDek,
  isFreshArticle,
  newsArticleNoIndex,
  IntegrityNotice,
  PersonalizationRibbon,
  StoryClusterPanel,
  TagsCard,
  LocationCard,
  SourceCard,
  RelatedNewsRail,
  articleEnding,
  type NewsDetailData,
  type NewsArticleFull,
} from './NewsDetail.parts';
import { PageContainer } from '@/components/layout/PageContainer';
import { FromTheGlossary } from '@/components/tags/FromTheGlossary';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';

interface DbCategory {
  slug: string;
  name: string;
  color: string;
}

export default function NewsDetail() {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const navigate = useLocalizedNavigate();
  // The fetch result is tagged with the slug it belongs to, so `loading` is
  // derived rather than reset by a synchronous setState inside the effect
  // (which cascades a second render on every navigation).
  const [loaded, setLoaded] = useState<{ slug: string; data: NewsDetailData | null } | null>(null);
  const [dbCategories, setDbCategories] = useState<DbCategory[]>([]);
  const { markRead } = useUserNewsReads();
  const { isAdmin, editMode } = useAdminEditMode();

  const loading = !slug || loaded?.slug !== slug;
  const data = loaded && loaded.slug === slug ? loaded.data : null;
  const article = data?.article ?? null;
  // Shared (cached) with the SourceCard: an episode's show page, if it has one.
  const { data: sourceProfile } = useNewsSourceProfile(
    article?.media_type === 'podcast' ? data?.sourceName : null,
  );

  // Patch a single article field in place after an inline admin edit.
  const patchArticle = (patch: Partial<NewsArticleFull>) =>
    setLoaded((prev) =>
      prev?.data
        ? { ...prev, data: { ...prev.data, article: { ...prev.data.article, ...patch } } }
        : prev,
    );

  // Mark the article as read once we have its id (drives streak + challenge progress).
  useEffect(() => {
    if (article?.id) void markRead(article.id);
  }, [article?.id, markRead]);

  const articleIds = useMemo(() => (article ? [article.id] : []), [article]);
  const { assets: articleAssets } = useEntityImageAssets('news_article', articleIds);
  const heroSrc = article
    ? resolveImageUrl({
        imageUrl: article.image_url,
        optimizedUrl: articleAssets.get(article.id)?.optimized_url ?? null,
        thumbnailUrl: articleAssets.get(article.id)?.thumbnail_url ?? null,
      })
    : null;

  // Per-article SEO tags (client-side; edge-rendered tags are tracked separately for crawlers).
  const articleTitle = article ? cleanTitle(article.title) : undefined;
  const articleExcerpt = article?.excerpt ? cleanExcerpt(article.excerpt).slice(0, 200) : undefined;
  useDetailMeta({
    status: loading ? 'loading' : !article ? 'notFound' : 'ready',
    notFoundTitle: t('newsDetail.notFound', 'Article Not Found'),
    title: articleTitle,
    description: articleExcerpt,
    ogImage: article?.image_url || undefined,
    ogType: 'article',
    canonicalPath: slug ? `/news/${slug}` : undefined,
    // Re-assert the edge's robots decision; useMeta strips any robots tag when
    // this is falsy, which was silently un-gating seo_indexable=false rows on
    // the JS render pass. See newsArticleNoIndex for the polarity rule.
    noIndex: article ? newsArticleNoIndex(article.seo_indexable) : undefined,
    // A podcast episode is not a NewsArticle. Emitting one with no audio in it
    // meant nothing could ever surface these 8,000+ URLs as listenable.
    jsonLd: article
      ? article.media_type === 'podcast'
        ? podcastEpisodeJsonLd({
            title: articleTitle ?? '',
            // The route param, not a column: NewsArticleFull is the shape
            // fetchNewsArticleBySlugOrId returns and does not carry `slug`.
            slug: slug ?? '',
            excerpt: article.excerpt,
            imageUrl: article.image_url,
            publishedAt: article.published_at,
            audioUrl: article.audio_url,
            // `sourceName` is destructured ~170 lines below this call. For a
            // podcast the publisher IS the show, and the crawler path
            // (functions/_lib/detail.ts) does the real news_sources lookup —
            // this is the JS-render copy, which only needs a name.
            showName: article.publisher_name,
          })
        : {
            '@context': 'https://schema.org',
            '@type': 'NewsArticle',
            headline: articleTitle,
            image: article.image_url ? [article.image_url] : undefined,
            datePublished: article.published_at || undefined,
            author: article.author
              ? { '@type': 'Person', name: cleanAuthor(article.author) }
              : undefined,
            publisher: {
              '@type': 'Organization',
              name: 'Queer Guide',
              logo: { '@type': 'ImageObject', url: 'https://queer.guide/icons/icon-192.png' },
            },
            mainEntityOfPage: {
              '@type': 'WebPage',
              '@id': `https://queer.guide/news/${slug}`,
            },
          }
      : undefined,
  });

  useEffect(() => {
    if (!slug) {
      navigate('/news');
      return;
    }

    let cancelled = false;

    fetchNewsCategories<DbCategory>().then((cats) => {
      if (!cancelled) setDbCategories(cats);
    });

    loadNewsDetail(slug)
      .then((result) => {
        if (cancelled) return;
        setLoaded({ slug, data: result });
        if (result) {
          // Increment views (RPC, fire-and-forget).
          supabase.rpc('increment_article_views', { article_id: result.article.id }).then(() => {});
        }
      })
      .catch((err) => {
        console.error('Error fetching article:', err);
        if (!cancelled) setLoaded({ slug, data: null });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, navigate]);

  // Merged-duplicate slug redirect (news_slug_redirects); client-side fallback
  // for in-app navigation — the edge middleware handles the SEO-correct 301.
  const redirectNewsSlug = useSlugRedirect(
    {
      redirectTable: 'news_slug_redirects',
      redirectIdColumn: 'article_id',
      entityTable: 'news_articles',
    },
    !loading && !article ? (slug ?? null) : null,
  );
  useEffect(() => {
    if (redirectNewsSlug) navigate(`/news/${redirectNewsSlug}`, { replace: true });
  }, [redirectNewsSlug, navigate]);

  const getCategoryLabel = (category: string) => {
    const dbCat = dbCategories.find(
      (c) => c.slug === category || c.name.toLowerCase() === category.toLowerCase(),
    );
    if (dbCat) return dbCat.name;
    return category?.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  // Authoritative category, falling back to the frozen legacy column for rows
  // the backfill has not reached. Reading `category` alone — as this page did —
  // meant a correctly classified article still showed no category anywhere.
  const articleCategory =
    (article as { category_canonical?: string | null } | null)?.category_canonical ||
    article?.category ||
    null;
  const hasCategory = !!articleCategory && articleCategory !== 'general';

  // Publish the breadcrumb trail to the global bar (News / [Category] / Title).
  useBreadcrumbs(
    article
      ? [
          { label: t('breadcrumb.news', 'News'), href: '/news' },
          ...(hasCategory
            ? [
                {
                  label: getCategoryLabel(articleCategory),
                  href: `/news?category=${articleCategory}`,
                },
              ]
            : []),
          { label: cleanTitle(article.title) },
        ]
      : null,
  );

  // Loading skeleton matching the 2-column grid pattern.
  if (loading) {
    return (
      <PageContainer>
        <div className="animate-pulse">
          <div className="mb-6 h-48 rounded-container bg-muted" />
          <div className="mb-4 h-6 w-2/5 rounded-element bg-muted" />
          <div className="mb-4 h-8 w-3/5 rounded-element bg-muted" />
          <div className="mb-6 flex gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-7 w-20 rounded-badge bg-muted" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="h-64 rounded-element bg-muted" />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <div className="h-40 rounded-element bg-muted" />
              <div className="h-32 rounded-element bg-muted" />
            </div>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (!article) {
    return (
      <PageContainer className="text-center">
        <h1 className="mb-4 text-xl font-bold">{t('newsDetail.notFound', 'Article Not Found')}</h1>
        <p className="mb-6 text-muted-foreground">
          {t('newsDetail.notFoundDesc', "The article you're looking for doesn't exist.")}
        </p>
        {/* asChild, not a Link wrapping a Button — that nests a <button>
            inside an <a>, which is invalid HTML. */}
        <Button asChild>
          <LocalizedLink to="/news" className="no-underline">
            <ArrowLeft size={16} className="mr-2" />
            {t('newsDetail.backToNews', 'Back to News')}
          </LocalizedLink>
        </Button>
      </PageContainer>
    );
  }

  const { sourceName, sourceUrl, originalPage, tags, cityNames, countryNames } = data!;
  const authorName = cleanAuthor(article.author || '');
  const excerptText = cleanExcerpt(article.excerpt || '');
  const contentText = article.content
    ? cleanContent(article.content, article.excerpt ?? '', article.title)
    : '';
  // We store the full third-party body for the ingest pipeline but only ever
  // RENDER a bounded excerpt — publishing the whole thing is republication.
  // `contentText` stays full for the admin editor and the reading estimate —
  // and where the body IS bounded, the byline says so (see `minReadFull`).
  const { text: bodyExcerpt, truncated: bodyTruncated } = boundArticleBody(contentText);
  const isPodcast = article.media_type === 'podcast';
  const rawDek = !isPodcast && excerptText ? extractDek(excerptText) : '';
  // The dek is the excerpt's first sentence; drop it when the body opens with
  // the same words, or the page prints that sentence twice.
  const dek = rawDek && !bodyRepeatsDek(rawDek, bodyExcerpt || excerptText) ? rawDek : '';
  const readMins = isPodcast ? null : estimateReadingTime(article.content, article.excerpt);
  const fresh = isFreshArticle(article.published_at);
  const categoryLabel = hasCategory ? getCategoryLabel(articleCategory) : null;
  const showSlug = sourceProfile?.podcastShowSlug ?? null;
  const ending = articleEnding({ isPodcast, truncated: bodyTruncated, sourceName });

  return (
    <PageContainer className="flex flex-col gap-4">
      <ReadingProgressBar />

      <div
        data-news-article-hero=""
        className="grid overflow-hidden rounded-panel bg-track-pink text-track-ring lg:has-[figure_img]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
      >
        <figure className="m-0 flex min-w-0 flex-col overflow-hidden bg-card text-card-foreground not-has-[img]:hidden">
          <Image
            src={heroSrc}
            alt={cleanTitle(article.title)}
            aspect={isPodcast ? 'square' : 'card'}
            frameClassName="lg:aspect-auto lg:min-h-80 lg:flex-1"
            className="lg:absolute lg:inset-0"
            sizes="(min-width: 1024px) 55vw, 100vw"
            fit={isPodcast ? 'contain' : 'cover'}
            imageRole="hero"
            rounded="none"
            priority
            collapseWhenMissing
            fallbackEntityType="news"
            fallbackKey={article.id}
          />
          {article.image_attribution && (
            <figcaption className="p-4 text-2xs text-muted-foreground">
              {article.image_attribution}
            </figcaption>
          )}
        </figure>

        <header className="flex min-w-0 flex-col gap-4 p-6 md:p-8">
          <div className="min-w-0">
            {isPodcast && showSlug && sourceName && (
              <LocalizedLink
                to={`/podcasts/${showSlug}`}
                className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-13 font-medium text-foreground"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {t('newsDetail.backToShow', 'Back to {{show}}', { show: sourceName })}
              </LocalizedLink>
            )}

            {/* Eyebrow: category · source · fresh · credibility */}
            <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-2">
              {categoryLabel && <Eyebrow className="text-inherit">{categoryLabel}</Eyebrow>}
              {sourceName && (
                <>
                  {categoryLabel && <span className="text-2xs text-inherit">·</span>}
                  <Eyebrow className="text-inherit">{sourceName}</Eyebrow>
                </>
              )}
              {fresh && (
                <span className="ml-1 inline-flex items-center gap-1">
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full bg-foreground animate-pulse"
                    aria-hidden="true"
                  />
                  <Eyebrow className="text-inherit">{t('newsDetail.fresh', 'New')}</Eyebrow>
                </span>
              )}
            </div>

            {/* Title */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h1 className="m-0 break-words text-balance text-headline font-bold leading-tight tracking-tight md:text-display">
                <Editable
                  contentType="news_articles"
                  recordId={article.id}
                  field="title"
                  value={article.title}
                  onSaved={(next) => patchArticle({ title: String(next ?? '') })}
                >
                  {cleanTitle(localizedNewsTitle(article, i18n.language))}
                </Editable>
              </h1>
              <ContentLangBadge language={article.content_language} text={article.title} />
              {article.is_featured && (
                <Badge variant="default" className="text-2xs">
                  {t('newsDetail.featured', 'Featured')}
                </Badge>
              )}
            </div>

            {/* Dek */}
            {dek && dek !== cleanTitle(article.title) && (
              <p className="mb-4 max-w-[60ch] text-body-lg leading-relaxed text-inherit">{dek}</p>
            )}

            {/* Meta row */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-13 text-inherit">
              {authorName && (
                <LocalizedLink
                  to={`/news/all?author=${encodeURIComponent(article.author ?? authorName)}`}
                  className="flex items-center gap-1 text-inherit no-underline hover:text-foreground hover:underline"
                  title={t('newsDetail.moreByAuthor', 'More by {{author}}', { author: authorName })}
                >
                  <User size={14} />
                  {t('newsDetail.byAuthor', 'By {{author}}', { author: authorName })}
                </LocalizedLink>
              )}
              {article.published_at && (
                <span className="flex items-center gap-1">
                  <Calendar size={14} />
                  {format(new Date(article.published_at), 'MMMM d, yyyy')}
                </span>
              )}
              {readMins && (
                <span className="flex items-center gap-1">
                  <BookOpen size={14} />
                  {/* Computed from the FULL stored body, which is deliberate: before
                    clicking through, the useful fact is how long the whole article
                    is, not how long our excerpt is. But in the byline row of a page
                    that renders ~1200 characters, a bare "9 min read" reads as a
                    claim about THIS page — which the page contradicts two lines
                    down at "Continue reading at the source". Measured on prod:
                    news_articles.content averages 3,789 chars and Washington Blade
                    17,077 against a 1200-char bound, so the mismatch is the common
                    case, not an edge one. Name the subject; don't drop the number. */}
                  {bodyTruncated && sourceName
                    ? t('newsDetail.minReadAtSource', '{{count}} min read at {{source}}', {
                        count: readMins,
                        source: sourceName,
                      })
                    : bodyTruncated
                      ? t('newsDetail.minReadFull', 'full article: {{count}} min read', {
                          count: readMins,
                        })
                      : t('newsDetail.minRead', '{{count}} min read', { count: readMins })}
                </span>
              )}
            </div>

            {/* Podcast episode: listening comes before any action that leaves. */}
            {isPodcast && !article.audio_url && (
              <p className="mt-6 text-muted-foreground">
                {t(
                  'newsDetail.audioUnavailable',
                  'Audio unavailable here. See the publisher for access.',
                )}
              </p>
            )}
            {isPodcast && article.audio_url && (
              <div className="mt-6 max-w-[68ch]">
                <PodcastPlayer
                  articleId={article.id}
                  audioUrl={article.audio_url}
                  title={cleanTitle(article.title)}
                  durationSeconds={article.duration_seconds}
                  showName={sourceName ?? null}
                  artwork={article.image_url ?? null}
                  href={slug ? `/news/${slug}` : null}
                />
              </div>
            )}
          </div>

          {/* Action row — the shared single action bar: one primary verb (the
            source), save + share, and report behind the overflow menu. */}
          <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
            {isAdmin && (
              <EditorsPickToggle
                articleId={article.id}
                initialValue={!!article.is_editors_pick}
                onChange={(next) => patchArticle({ is_editors_pick: next })}
              />
            )}
            <DetailActionBar
              primary={
                /* An episode's primary verb is the player above; its original
                 page is offered once, in the attribution at the end. */
                isPodcast || !originalPage ? undefined : (
                  <Button asChild>
                    <a href={originalPage} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={16} aria-hidden="true" />
                      {sourceName
                        ? t('newsDetail.readAtNamedSource', 'Read at {{source}}', {
                            source: sourceName,
                          })
                        : t('newsDetail.readAtSource', 'Read at source')}
                    </a>
                  </Button>
                )
              }
              save={<FavoriteButton itemId={article.id} type="news" size="tap" />}
              share={
                <ShareMenu
                  url={window.location.href}
                  title={articleTitle}
                  label={t('newsDetail.share', 'Share')}
                  iconOnly
                  variant="ghost"
                  size="default"
                  entity={{
                    entity_table: 'news_articles',
                    entity_id: article.id,
                    title: articleTitle ?? article.title,
                    subtitle: sourceName ?? null,
                    image_url: article.image_url ?? null,
                    path: `/news/${slug ?? article.id}`,
                  }}
                />
              }
              more={[
                <ReportButton
                  key="report"
                  showLabel
                  contentType="news_article"
                  contentId={article.id}
                />,
              ]}
              admin={
                /* `news_articles` — the registry key (the table), not the singular
                 `news_article` the ReportButton uses for its own taxonomy. */
                <AdminEditButton
                  contentType="news_articles"
                  contentId={article.id}
                  contentName={articleTitle}
                  currentData={article as unknown as Record<string, unknown>}
                  onSaved={() => window.location.reload()}
                  exportable
                />
              }
            />
          </div>
        </header>
      </div>

      <IntegrityNotice flags={article.integrity_flags} />

      <div className="empty:hidden">
        <PersonalizationRibbon
          countryIds={article.country_ids}
          cityIds={article.city_ids}
          countryNames={countryNames}
          cityNames={cityNames}
        />
      </div>

      {/* 2-column layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Main */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Editorial note ("Why this matters") — admin-curated, monochrome blockquote.
              Shown to everyone when populated. Admins reveal a placeholder slot by holding
              Alt so they can alt-click to author one (never shown during normal browsing). */}
          {/* "Why this matters" — admin-curated, shown to everyone when populated.
              The empty authoring placeholder stays hidden during normal browsing;
              admins reveal it by holding Alt (#1812). */}
          {(article.editorial_note || editMode) && (
            <aside
              aria-label={t('newsDetail.whyThisMatters', 'Why this matters')}
              className="rounded-panel bg-track-yellow p-6 text-track-ring md:p-8"
            >
              <p className="m-0 text-2xs uppercase tracking-[0.2em] text-muted-foreground">
                {t('newsDetail.whyThisMatters', 'Why this matters')}
              </p>
              <Editable
                contentType="news_articles"
                recordId={article.id}
                field="editorial_note"
                value={article.editorial_note ?? ''}
                onSaved={(next) => patchArticle({ editorial_note: (next as string) || null })}
                as="div"
                className="mt-2"
              >
                {article.editorial_note ? (
                  <p className="m-0 text-base italic leading-relaxed">{article.editorial_note}</p>
                ) : (
                  <p className="m-0 text-base italic leading-relaxed text-muted-foreground">
                    {t(
                      'newsDetail.editorialPlaceholder',
                      'Alt-click to add the stakes — 1–3 sentences on why this story matters.',
                    )}
                  </p>
                )}
              </Editable>
            </aside>
          )}

          {/* Body */}
          <article className="min-w-0 rounded-panel bg-card p-6 text-card-foreground md:p-8 [&>div]:max-w-[68ch]">
            {!isPodcast && (contentText || excerptText) && (
              <p className="mb-2 text-2xs uppercase tracking-wide text-muted-foreground">
                {sourceName
                  ? t('newsDetail.excerptFrom', 'Excerpt from {{source}}', { source: sourceName })
                  : t('newsDetail.excerpt', 'Excerpt')}
              </p>
            )}
            {isPodcast && (
              <>
                <PodcastEpisodeText
                  content={article.content}
                  notes={article.podcast_show_notes}
                  summary={article.podcast_summary}
                  version={article.podcast_text_version}
                />
                <PodcastTranscriptLinks
                  content={article.content}
                  links={article.podcast_transcript_links}
                />
              </>
            )}
            {(!isPodcast || editMode) && (
              <Editable
                contentType="news_articles"
                recordId={article.id}
                field={contentText || !excerptText ? 'content' : 'excerpt'}
                value={contentText || excerptText || ''}
                onSaved={(next) =>
                  patchArticle({
                    [contentText || !excerptText ? 'content' : 'excerpt']: String(next ?? ''),
                  } as Partial<NewsArticleFull>)
                }
                fieldOverride={{ type: 'textarea' }}
                as="div"
              >
                {/* These links decorate OUR RENDERING of a publisher's excerpt.
                  Nothing is written back to `news_articles.content`, so the
                  stored text stays the publisher's words verbatim. */}
                {contentText ? (
                  <p
                    className="whitespace-pre-line text-body-lg text-foreground"
                    style={{ lineHeight: 1.8 }}
                  >
                    <GlossaryLinkedText text={bodyExcerpt} />
                  </p>
                ) : excerptText ? (
                  <p className="text-body-lg text-foreground" style={{ lineHeight: 1.8 }}>
                    <GlossaryLinkedText text={excerptText} />
                  </p>
                ) : (
                  <p className="text-body-lg italic text-muted-foreground">
                    {t('newsDetail.bodyFallback', 'The full story lives on the original source.')}
                  </p>
                )}
              </Editable>
            )}

            {/* ONE ending continuation, carrying the attribution. We bound the
                body to an excerpt, so when it is cut this is the prominent next
                step; otherwise it is a quiet credit. */}
            {originalPage && (
              <p
                className={
                  ending.prominent ? 'mt-6 text-body-lg' : 'mt-8 text-sm text-muted-foreground'
                }
              >
                {ending.lead && (
                  <>
                    {t(ending.lead.key, {
                      defaultValue: ending.lead.defaultValue,
                      ...(ending.lead.values ?? {}),
                    })}{' '}
                  </>
                )}
                <a href={originalPage} target="_blank" rel="noopener noreferrer">
                  {t(ending.link.key, {
                    defaultValue: ending.link.defaultValue,
                    ...(ending.link.values ?? {}),
                  })}
                </a>
              </p>
            )}
          </article>
        </div>

        {/* Sidebar */}
        <div className="flex min-w-0 flex-col gap-4">
          <StoryClusterPanel articleId={article.id} />
          <TagsCard tags={tags} />
          <LocationCard
            cityIds={article.city_ids}
            countryIds={article.country_ids}
            cityNames={cityNames}
            countryNames={countryNames}
          />
          <SourceCard
            sourceName={sourceName}
            sourceUrl={sourceUrl}
            sourceId={article.source_id}
            lastVerifiedAt={article.last_verified_at}
            isPodcast={isPodcast}
          />
        </div>
      </div>

      <FromTheGlossary tags={tags} className="mt-8" />

      <div className="mt-8 empty:hidden">
        <MilestonesForEntity entityType="news" entityId={article.id} />
      </div>
      <RelatedNewsRail articleId={article.id} className="mt-8" />
    </PageContainer>
  );
}
