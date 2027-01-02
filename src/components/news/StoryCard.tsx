import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ExternalImg } from '@/components/ui/ExternalImg';
import { Layers, Clock } from '@/components/icons';
import { formatDistanceToNow } from 'date-fns';
import { dateFnsLocaleFor } from '@/i18n/dateFnsLocale';
import { useTranslation } from 'react-i18next';
import { safeText } from '@/utils/safeDisplay';
import { cleanTitle, cleanNewsPreview } from '@/utils/htmlDecode';
import { resolveNewsImage } from '@/utils/resolveNewsImage';
import type { EntityImageAsset } from '@/hooks/useEntityImageAssets';
import { useState } from 'react';
import type { NewsStory, NewsStoryArticle } from '@/hooks/useNewsStories';

interface StoryCardProps {
  story: NewsStory;
  hero?: NewsStoryArticle;
  imageAsset?: EntityImageAsset;
  tone?: 'paper' | 'green' | 'ink';
}

export const StoryCard = ({ story, hero, imageAsset, tone = 'paper' }: StoryCardProps) => {
  const { t, i18n } = useTranslation();
  const [imgFailed, setImgFailed] = useState(false);
  const source = resolveNewsImage({
    imageUrl: hero?.image_url,
    optimizedUrl: imageAsset?.optimized_url,
    thumbnailUrl: imageAsset?.thumbnail_url,
  });
  const title = safeText(cleanTitle(story.title));
  const preview = cleanNewsPreview(safeText(hero?.excerpt), title);
  const surface = {
    paper: 'bg-card text-card-foreground',
    green: 'bg-track-green text-track-ring',
    ink: 'bg-track-ring text-white',
  }[tone];
  return (
    <LocalizedLink
      to={`/news/story/${story.slug}`}
      className={`group flex h-full min-w-0 flex-col overflow-hidden rounded-panel no-underline transition-transform duration-fast hover:-translate-y-0.5 motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-current ${surface}`}
    >
      <div className="flex flex-1 flex-col gap-4 p-6 md:p-8">
        <p className="m-0 flex items-center gap-2 text-xs font-semibold">
          <Layers size={16} aria-hidden="true" />
          {t('pages.news.articleCount', 'Articles: {{n}}', { n: story.article_count })}
        </p>
        <h3 className="m-0 break-words font-display text-headline leading-tight group-hover:underline underline-offset-4">
          {title}
        </h3>
        {preview && <p className="m-0 line-clamp-3 text-base leading-relaxed">{preview}</p>}
        <div className="mt-auto flex items-center gap-2 pt-4 text-xs leading-relaxed">
          <Clock size={16} aria-hidden="true" />
          <span>
            {t('pages.news.updated', 'Updated {{time}}', {
              time: formatDistanceToNow(new Date(story.last_updated_at), {
                addSuffix: true,
                locale: dateFnsLocaleFor(i18n?.language),
              }),
            })}
          </span>
        </div>
      </div>
      {source && !imgFailed && (
        <div className="relative order-first shrink-0 overflow-hidden">
          <ExternalImg
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            cfWidth={800}
            sizes="(max-width: 768px) 100vw, 33vw"
            src={source}
            alt=""
            role="presentation"
            width={800}
            height={450}
            className="block h-auto max-h-[32rem] w-full object-contain"
            onError={() => setImgFailed(true)}
          />
        </div>
      )}
    </LocalizedLink>
  );
};
