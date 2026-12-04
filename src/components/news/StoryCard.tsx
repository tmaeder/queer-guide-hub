import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ExternalImg } from '@/components/ui/ExternalImg';
import { Layers, Clock } from '@/components/icons';
import { formatDistanceToNow } from 'date-fns';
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
}

export const StoryCard = ({ story, hero, imageAsset }: StoryCardProps) => {
  const [imgFailed, setImgFailed] = useState(false);
  const source = resolveNewsImage({
    imageUrl: hero?.image_url,
    optimizedUrl: imageAsset?.optimized_url,
    thumbnailUrl: imageAsset?.thumbnail_url,
  });
  const title = safeText(cleanTitle(story.title));
  const preview = cleanNewsPreview(safeText(hero?.excerpt), title);

  return (
    <LocalizedLink
      to={`/news/story/${story.slug}`}
      className="group flex h-full min-w-0 flex-col overflow-hidden rounded-container border border-border bg-background no-underline text-inherit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {source && !imgFailed && (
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
          className="aspect-[16/9] w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      )}
      <div className="flex flex-1 flex-col gap-4 p-6">
        <p className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
          <Layers size={16} aria-hidden="true" />
          {story.article_count} articles
        </p>
        <h3 className="m-0 break-words font-display text-title leading-snug group-hover:underline underline-offset-4">
          {title}
        </h3>
        {preview && (
          <p className="m-0 line-clamp-3 text-15 leading-relaxed text-muted-foreground">
            {preview}
          </p>
        )}
        <div className="mt-auto flex items-center gap-2 text-xs leading-relaxed text-muted-foreground">
          <Clock size={16} aria-hidden="true" />
          <span>
            Updated {formatDistanceToNow(new Date(story.last_updated_at), { addSuffix: true })}
          </span>
        </div>
      </div>
    </LocalizedLink>
  );
};
