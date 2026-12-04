import { ExternalImg } from '@/components/ui/ExternalImg';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { BookOpen } from '@/components/icons';
import { formatDistanceToNow } from 'date-fns';
import { estimateReadingTime } from '@/lib/share';
import type { Tables } from '@/integrations/supabase/types';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { memo, useState, useMemo } from 'react';
import { cleanTitle, cleanAuthor, cleanNewsPreview } from '@/utils/htmlDecode';
import { getFallbackImage } from '@/utils/fallbackImages';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { StationPlate } from '@/components/ui/StationPlate';
import { StationBadge } from '@/components/ui/StationBadge';
import { newsGlyph } from '@/lib/cardGlyphs';
import { resolveNewsImage } from '@/utils/resolveNewsImage';
import type { EntityImageAsset } from '@/hooks/useEntityImageAssets';
import { safeText } from '@/utils/safeDisplay';
import { resolvePublisherName } from '@/lib/publisherName';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import type { NewsCategory } from '@/hooks/useNews';
import { useTranslation } from 'react-i18next';
import { localizedNewsTitle } from '@/lib/newsTitle';
import { ContentLangBadge } from '@/components/i18n/ContentLangBadge';

type NewsArticle = Tables<'news_articles'> & {
  news_sources?: Tables<'news_sources'>;
  // Podcast columns (migration 20260623063103); not yet in generated types.
  media_type?: string | null;
  audio_url?: string | null;
  duration_seconds?: number | null;
};

interface NewsCardProps {
  article?: NewsArticle;
  loading?: boolean;
  onViewArticle?: (articleId: string) => void;
  onFilterByTag?: (tag: string) => void;
  onFilterBySource?: (sourceId: string, sourceName: string) => void;
  onFilterByCategory?: (category: string) => void;
  onFilterByAuthor?: (author: string) => void;
  showFullContent?: boolean;
  cityNames?: Record<string, string>;
  countryNames?: Record<string, string>;
  sourcesMap?: Record<string, { id: string; name: string; url?: string }>;
  tags?: string[];
  categoriesMap?: Record<string, NewsCategory>;
  variant?: 'default' | 'headline' | 'featured' | 'compact' | 'lead' | 'section-hero' | 'editorial';
  priority?: boolean;
  hideDate?: boolean;
  density?: 'comfortable' | 'compact';
  imageAsset?: EntityImageAsset;
  tone?: 'pink' | 'blue' | 'yellow' | 'green' | 'ink' | 'paper';
  mediaSide?: boolean;
  className?: string;
}

const HIDDEN_CATEGORY_VALUES = new Set(['general', 'rss-news', 'rss_news']);
const isHiddenCategory = (v?: string | null) =>
  !v || HIDDEN_CATEGORY_VALUES.has(String(v).toLowerCase());

const NewsCardImpl = ({
  article,
  loading = false,
  onViewArticle: _onViewArticle,
  onFilterByTag: _onFilterByTag,
  onFilterBySource: _onFilterBySource,
  onFilterByCategory: _onFilterByCategory,
  onFilterByAuthor: _onFilterByAuthor,
  showFullContent: _showFullContent = false,
  cityNames: _cityNames = {},
  countryNames: _countryNames = {},
  sourcesMap = {},
  // Kept on the props contract for callers, but no longer rendered: tags used
  // to stand in for a missing category, which disguised the classification gap.
  tags: _tags = [],
  categoriesMap = {},
  variant = 'default',
  priority = false,
  hideDate = false,
  density = 'comfortable',
  imageAsset,
  tone,
  mediaSide = false,
  className = '',
}: NewsCardProps) => {
  const { t, i18n } = useTranslation();
  const [imgFailed, setImgFailed] = useState(false);
  const fallbackSrc = useMemo(() => getFallbackImage('news', article?.id), [article?.id]);

  if (loading || !article) {
    return (
      <div>
        <PageLoadingState count={1} />
      </div>
    );
  }

  const displaySource = resolvePublisherName({
    publisherName: safeText((article as Record<string, unknown>).publisher_name),
    url: safeText(article.url),
    sourceName: safeText(sourcesMap[article.source_id]?.name),
  });

  const getCategoryLabel = (category: string) => {
    const catEntry = Object.values(categoriesMap).find(
      (c) => c.slug === category || c.name.toLowerCase() === category.toLowerCase(),
    );
    if (catEntry) return catEntry.name;
    return category?.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const authorName = safeText(cleanAuthor(safeText(article.author)));
  const articleAny = article as Record<string, unknown>;
  const localizedTitle = localizedNewsTitle(
    {
      title: article.title,
      title_i18n: articleAny.title_i18n as Record<string, string> | null | undefined,
    },
    i18n.language,
  );
  const safeTitle = safeText(cleanTitle(safeText(localizedTitle)));
  const excerptText = safeText(cleanNewsPreview(safeText(article.excerpt), safeTitle));
  const contentLanguage = (articleAny.content_language as string | null | undefined) ?? null;
  // Authoritative language badge — renders nothing when the article language
  // matches the UI locale or is unknown. Flags untranslated foreign cards.
  const langBadge = <ContentLangBadge language={contentLanguage} text={article.title} />;
  const canonical =
    typeof articleAny.category_canonical === 'string'
      ? (articleAny.category_canonical as string)
      : null;
  // category_canonical is authoritative; the legacy `category` column is frozen
  // (free text, last written 2026-02) and read only as a fallback for rows the
  // backfill has not reached yet. Deliberately no tag fallback: showing an
  // arbitrary tag in the category slot manufactured a plausible-looking
  // category out of unrelated data, which is why four months of entirely
  // uncategorised articles looked perfectly normal on the page.
  const displayCategory = !isHiddenCategory(canonical)
    ? canonical
    : !isHiddenCategory(article.category)
      ? article.category
      : null;
  const categoryDisplay = displayCategory ? getCategoryLabel(displayCategory) : null;
  const isPremium = (article as Record<string, unknown>).is_premium === true;

  const resolvedSrc = resolveNewsImage({
    imageUrl: article.image_url,
    optimizedUrl: imageAsset?.optimized_url ?? null,
    thumbnailUrl: imageAsset?.thumbnail_url ?? null,
  });
  const effectiveImage = resolvedSrc && !imgFailed ? resolvedSrc : fallbackSrc;
  const imageWidth =
    variant === 'lead' ? 1200 : variant === 'compact' || variant === 'editorial' ? 480 : 1200;
  const imageSizes =
    variant === 'lead'
      ? '100vw'
      : variant === 'compact' || variant === 'editorial'
        ? '160px'
        : '(max-width: 768px) 100vw, 50vw';
  const hasImage = Boolean(resolvedSrc) && !imgFailed;
  const glyph = newsGlyph(
    typeof articleAny.category_canonical === 'string' ? articleAny.category_canonical : null,
  );
  const plate = (className: string) => (
    <StationPlate theme="news" fallbackKey={article.id} icon={glyph} className={className} />
  );

  const readingTime = estimateReadingTime(
    article.content as string | null | undefined,
    article.excerpt,
  );

  const relativeDate =
    !hideDate && article.published_at
      ? formatDistanceToNow(new Date(article.published_at), { addSuffix: true })
      : null;
  const dek = excerptText;

  const isPodcast = article.media_type === 'podcast';
  // Was two hardcoded English strings. They rendered untranslated in all 11
  // locales, and nothing caught it because neither went through t().
  const podcastLabel = isPodcast
    ? (() => {
        const secs = Number(article.duration_seconds);
        if (Number.isFinite(secs) && secs > 0) {
          return `🎧 ${t('podcasts.badgeWithDuration', 'Podcast · {{minutes}} min', {
            minutes: Math.round(secs / 60),
          })}`;
        }
        return `🎧 ${t('podcasts.badge', 'Podcast')}`;
      })()
    : null;

  const eyebrowParts = [
    podcastLabel,
    categoryDisplay,
    displaySource,
    relativeDate,
    isPremium ? 'Premium' : null,
    hideDate && article.is_featured ? 'Featured' : null,
  ].filter(Boolean) as string[];

  if (variant === 'lead' || variant === 'section-hero' || variant === 'editorial') {
    const isLead = variant === 'lead';
    const Heading = isLead ? 'h2' : 'h3';
    const tileTone = tone ?? (isLead ? 'pink' : variant === 'section-hero' ? 'blue' : 'paper');
    const surfaces = {
      pink: 'bg-track-pink text-track-ring',
      blue: 'bg-track-blue text-track-ring',
      yellow: 'bg-track-yellow text-track-ring',
      green: 'bg-track-green text-track-ring',
      ink: 'bg-track-ring text-white',
      paper: 'bg-card text-card-foreground',
    };
    return (
      <article
        data-news-tile={tileTone}
        className={`group relative flex h-full min-w-0 flex-col overflow-hidden rounded-panel transition-transform duration-200 hover:-translate-y-1 motion-reduce:transform-none [&_[data-slot=badge]]:self-start [&_[data-slot=badge]]:text-inherit [&_[data-slot=badge]]:border-current ${surfaces[tileTone]} ${className}`}
      >
        <div
          className={`flex flex-1 ${mediaSide && hasImage ? 'flex-col md:flex-row' : 'flex-col'}`}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-4 p-6 md:p-8">
            <div className="flex min-w-0 items-start gap-4 pr-12">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-current"
              >
                <TransitIcon name={glyph} size={20} />
              </span>
              <p className="m-0 min-w-0 text-xs font-medium leading-relaxed">
                {categoryDisplay && <span className="block font-semibold">{categoryDisplay}</span>}
                {[displaySource, relativeDate].filter(Boolean).join(' · ')}
              </p>
            </div>
            <Heading
              className={`m-0 break-words font-display leading-tight tracking-tight text-balance group-hover:underline underline-offset-4 ${isLead ? 'text-headline md:text-display' : 'text-headline'}`}
            >
              {safeTitle}
            </Heading>
            {langBadge && <div className="self-start">{langBadge}</div>}
            {isPodcast && (
              <p className="m-0 text-xs font-semibold">{podcastLabel?.replace(/^🎧\s*/, '')}</p>
            )}
            {dek && (density !== 'compact' || mediaSide || isLead) && (
              <p className="m-0 max-w-reading line-clamp-3 text-base leading-relaxed">{dek}</p>
            )}
            {authorName && <p className="m-0 mt-auto pt-4 text-xs font-medium">By {authorName}</p>}
          </div>
          {hasImage && (
            <div
              className={`relative order-first shrink-0 overflow-hidden ${mediaSide ? `${isPodcast ? 'aspect-square' : 'aspect-[16/9]'} md:order-last md:aspect-auto md:w-2/5 md:min-h-64` : isPodcast ? 'aspect-square' : 'aspect-[16/9]'}`}
            >
              <ExternalImg
                loading={priority ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : 'auto'}
                decoding="async"
                referrerPolicy="no-referrer"
                cfWidth={imageWidth}
                sizes={mediaSide ? '(max-width: 768px) 100vw, 40vw' : imageSizes}
                src={effectiveImage}
                alt=""
                role="presentation"
                width={1200}
                height={675}
                className={`absolute inset-0 h-full w-full ${isPodcast ? 'object-contain' : 'object-cover'}`}
                onError={() => setImgFailed(true)}
              />
            </div>
          )}
        </div>
        <LocalizedLink
          to={`/news/${article.slug}`}
          aria-label={safeTitle}
          className="absolute inset-0 rounded-panel focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-current"
        />
        <span className="absolute right-6 top-6 z-10 rounded-full bg-background text-foreground md:right-8 md:top-8">
          <FavoriteButton itemId={article.id} type="news" />
        </span>
      </article>
    );
  }

  // Headline variant: ultra-compact, no image
  if (variant === 'headline') {
    return (
      <LocalizedLink
        to={`/news/${article.slug}`}
        className="flex items-center gap-4 py-4 px-4 transition-colors hover:bg-muted no-underline text-inherit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex-1 min-w-0">
          <h3 className="text-13 font-semibold truncate m-0">{safeTitle}</h3>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 text-2xs uppercase tracking-wider text-muted-foreground">
          {eyebrowParts.map((part, i) => (
            <span key={i} className="whitespace-nowrap">
              {part}
            </span>
          ))}
          {langBadge}
        </div>
      </LocalizedLink>
    );
  }

  // Featured variant: large hero card
  if (variant === 'featured') {
    return (
      <div className="relative flex flex-col md:flex-row gap-6 cursor-pointer transition-opacity hover:opacity-90">
        <div className="md:flex-[0_0_45%] rounded-container overflow-hidden">
          {hasImage ? (
            <ExternalImg
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              decoding="async"
              referrerPolicy="no-referrer"
              cfWidth={imageWidth}
              sizes={imageSizes}
              src={effectiveImage}
              alt={safeTitle}
              width={800}
              height={320}
              style={{ width: '100%', height: 320, objectFit: 'cover' }}
              className="block"
              onError={() => setImgFailed(true)}
            />
          ) : (
            plate('block w-full h-[320px]')
          )}
        </div>
        <div className="flex-1 flex flex-col justify-center gap-2">
          {eyebrowParts.length > 0 && (
            <p className="text-2xs uppercase tracking-wider text-muted-foreground">
              {eyebrowParts.join(' · ')}
            </p>
          )}
          <h3 className="text-title font-bold leading-tight m-0">{safeTitle}</h3>
          {langBadge}
          {excerptText && (
            <p
              className="text-sm text-muted-foreground overflow-hidden"
              style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}
            >
              {excerptText}
            </p>
          )}
          <div className="flex items-center gap-2 text-2xs uppercase tracking-wider text-muted-foreground">
            {authorName && (
              <span className="inline-flex items-center gap-1 rounded-element bg-muted px-2 py-1">
                By {authorName}
              </span>
            )}
            {readingTime !== null && (
              <span className="inline-flex items-center gap-1 rounded-element bg-muted px-2 py-1">
                <BookOpen size={12} aria-hidden="true" /> {readingTime} min
              </span>
            )}
          </div>
        </div>
        {/* Card-wide click target — overlay sibling, never a wrapper (see EventCard). */}
        <LocalizedLink
          to={`/news/${article.slug}`}
          aria-label={safeTitle}
          className="absolute inset-0 rounded-container no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        />
      </div>
    );
  }

  // Compact list variant: thumbnail left, text right
  if (variant === 'compact') {
    return (
      <div className="relative flex gap-4 p-4 rounded-container hover:bg-muted">
        {hasImage ? (
          <ExternalImg
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            referrerPolicy="no-referrer"
            cfWidth={imageWidth}
            sizes={imageSizes}
            src={effectiveImage}
            alt=""
            role="presentation"
            width={160}
            height={120}
            className="rounded-element shrink-0"
            style={{ width: 160, height: 120, objectFit: 'cover' }}
            onError={() => setImgFailed(true)}
          />
        ) : (
          plate('block h-[120px] w-[160px] shrink-0 rounded-element')
        )}
        <div className="flex flex-col gap-2 min-w-0 flex-1">
          {eyebrowParts.length > 0 && (
            <p className="text-2xs uppercase tracking-wider text-muted-foreground truncate">
              {eyebrowParts.join(' · ')}
            </p>
          )}
          <h3
            className="text-15 font-semibold leading-snug m-0 overflow-hidden"
            style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
          >
            {safeTitle}
          </h3>
          {langBadge}
          {excerptText && (
            <p
              className="text-sm text-muted-foreground overflow-hidden"
              style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
            >
              {excerptText}
            </p>
          )}
          <div className="flex items-center gap-2 text-2xs uppercase tracking-wider text-muted-foreground mt-auto">
            {readingTime !== null && (
              <span className="inline-flex items-center gap-1 rounded-element bg-muted px-2 py-1">
                {readingTime} min
              </span>
            )}
          </div>
        </div>
        {/* Card-wide click target — overlay sibling, never a wrapper (see EventCard). */}
        <LocalizedLink
          to={`/news/${article.slug}`}
          aria-label={safeTitle}
          className="absolute inset-0 rounded-container no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        />
      </div>
    );
  }

  // Default card variant
  return (
    <CardHoverEffect>
      {/* No inline borderColor: an inline style beats every class, so it
          silently killed the hover border below. Card already defaults to
          `border-border`. */}
      <Card className="cursor-pointer">
        <CardHeader style={{ flexDirection: 'column' }} className="flex gap-2 p-0">
          <div className="relative overflow-hidden rounded-container">
            {hasImage ? (
              <ExternalImg
                loading={priority ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : 'auto'}
                decoding="async"
                referrerPolicy="no-referrer"
                role="presentation"
                cfWidth={imageWidth}
                sizes={imageSizes}
                src={effectiveImage}
                alt={safeTitle}
                width={400}
                height={density === 'compact' ? 140 : 192}
                className="transition-transform duration-slow group-hover:scale-[1.04] motion-reduce:transform-none"
                style={{
                  width: '100%',
                  height: density === 'compact' ? 140 : 192,
                  objectFit: 'cover',
                  display: 'block',
                }}
                onError={() => setImgFailed(true)}
              />
            ) : (
              plate(density === 'compact' ? 'block w-full h-[140px]' : 'block w-full h-[192px]')
            )}
          </div>
        </CardHeader>

        <CardContent style={{ flexDirection: 'column' }} className="flex gap-2 p-6">
          {/* A photo card carries the category's mark on the seam; the plate
              already draws it when there is no photo. */}
          {hasImage && <StationBadge glyph={glyph} className="-mt-12" />}
          {eyebrowParts.length > 0 && (
            <p className="text-2xs uppercase tracking-wider text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap">
              {eyebrowParts.join(' · ')}
            </p>
          )}

          <h3
            className="font-semibold m-0 text-15 leading-tight overflow-hidden decoration-2 underline-offset-4 group-hover:underline"
            style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
          >
            {safeTitle}
          </h3>
          {langBadge}

          {excerptText && (
            <p
              className="text-sm text-muted-foreground overflow-hidden"
              style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
            >
              {excerptText}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-4">
            <div className="flex items-center gap-2 text-2xs uppercase tracking-wider text-muted-foreground min-w-0">
              {readingTime !== null && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-element bg-muted px-2 py-1">
                  <BookOpen size={12} aria-hidden="true" /> {readingTime} min
                </span>
              )}
              {authorName && (
                <span className="truncate inline-flex items-center gap-1 rounded-element bg-muted px-2 py-1">
                  By {authorName}
                </span>
              )}
            </div>

            <div
              className="relative z-10 flex items-center gap-1 shrink-0"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              role="presentation"
            >
              <FavoriteButton itemId={article.id} type="news" />
            </div>
          </div>
        </CardContent>
      </Card>
      {/* Card-wide click target — overlay sibling, never a wrapper (see EventCard).
          Replaces the former onClick-on-div, which had no href and no keyboard access. */}
      <LocalizedLink
        to={`/news/${article.slug}`}
        aria-label={safeTitle}
        className="absolute inset-0 rounded-container no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      />
    </CardHoverEffect>
  );
};

// Memoized: rendered in long news grids/lists — skip re-render when props are
// referentially stable (parents should pass stable handlers).
export const NewsCard = memo(NewsCardImpl);
