import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { KnowledgeTopicMediaAsset } from '@/config/knowledgeTopicMedia';

export function KnowledgeTopicMedia({
  media,
  priority = false,
}: {
  media: KnowledgeTopicMediaAsset;
  priority?: boolean;
}) {
  const base = '/images/knowledge/topics/';
  const reducedMotion = useReducedMotion();
  const illustration = media.kind === 'video';
  return (
    <figure className={illustration ? 'knowledge-topic-motion m-0 min-w-0' : 'm-0 min-w-0'}>
      <div className={illustration ? 'knowledge-topic-illustration' : undefined}>
        {illustration && !reducedMotion ? (
          <video
            key={media.file}
            src={`${base}${media.file}`}
            poster={`${base}${media.poster}`}
            width={media.width}
            height={media.height}
            aria-label={media.alt}
            autoPlay
            loop
            playsInline
            muted
            preload="metadata"
            className="absolute inset-0 h-full w-full object-cover"
            style={{ objectPosition: media.position }}
          />
        ) : (
          <img
            src={`${base}${illustration ? media.poster : media.file}`}
            width={media.width}
            height={media.height}
            alt={media.alt}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            className={
              illustration
                ? 'absolute inset-0 h-full w-full object-cover'
                : 'h-auto max-h-[32rem] w-full rounded-container object-contain'
            }
            style={illustration ? { objectPosition: media.position } : undefined}
          />
        )}
      </div>
      <figcaption
        className={
          illustration
            ? 'knowledge-topic-motion-credit text-13'
            : 'mt-1 text-13 text-muted-foreground'
        }
      >
        <a
          href={media.source}
          className={`inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${illustration ? 'pointer-events-auto bg-foreground/80 px-4 text-background' : 'hover:text-foreground'}`}
        >
          {media.credit}
        </a>
      </figcaption>
    </figure>
  );
}
