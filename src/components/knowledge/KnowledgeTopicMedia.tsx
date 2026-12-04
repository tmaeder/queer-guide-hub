import type { KnowledgeTopicMediaAsset } from '@/config/knowledgeTopicMedia';

export function KnowledgeTopicMedia({
  media,
  priority = false,
}: {
  media: KnowledgeTopicMediaAsset;
  priority?: boolean;
}) {
  const base = '/images/knowledge/topics/';
  return (
    <figure className="m-0 min-w-0">
      <div>
        {media.kind === 'video' ? (
          <video
            key={media.file}
            src={`${base}${media.file}`}
            poster={`${base}${media.poster}`}
            width={media.width}
            height={media.height}
            aria-label={media.alt}
            controls
            playsInline
            muted
            preload="none"
            className="max-h-[32rem] w-full rounded-container object-contain"
          />
        ) : (
          <img
            src={`${base}${media.file}`}
            width={media.width}
            height={media.height}
            alt={media.alt}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            className="h-auto max-h-[32rem] w-full rounded-container object-contain"
          />
        )}
      </div>
      <figcaption className="mt-1 text-13 text-muted-foreground">
        <a
          href={media.source}
          className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {media.credit}
        </a>
      </figcaption>
    </figure>
  );
}
