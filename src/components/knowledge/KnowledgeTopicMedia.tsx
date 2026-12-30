import type { ReactNode } from 'react';
import { KnowledgeCover } from './KnowledgeSectionIntro';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { KnowledgeTopicMediaAsset } from '@/config/knowledgeTopicMedia';

export function KnowledgeTopicMedia({
  media,
  children,
  priority = false,
}: {
  media: KnowledgeTopicMediaAsset;
  children?: ReactNode;
  priority?: boolean;
}) {
  const base = '/images/knowledge/topics/';
  const reducedMotion = useReducedMotion();
  const illustration = media.kind === 'video';
  const visual =
    illustration && !reducedMotion ? (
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
            ? 'absolute inset-0 h-full w-full object-contain'
            : 'mx-auto h-auto max-h-[70svh] w-auto max-w-full rounded-container object-contain'
        }
        style={{
          objectPosition: media.position ?? (children && !illustration ? '50% 32%' : undefined),
        }}
      />
    );
  if (children && illustration) {
    return (
      <figure className="knowledge-cover relative isolate m-0 overflow-hidden rounded-panel bg-track-ring">
        <div className="absolute inset-0 -z-20">{visual}</div>
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-linear-to-t from-track-ring/95 via-track-ring/50 to-transparent md:bg-linear-to-r rtl:md:bg-linear-to-l"
        />
        <div className="px-4 pb-14 pt-48 sm:px-8 md:w-2/3 md:py-16 lg:w-3/5 lg:px-12 lg:py-20">
          {children}
        </div>
        <figcaption className="relative -mt-10 flex justify-end px-4 pb-4">
          <a
            className="inline-flex min-h-6 items-center rounded-element bg-track-ring/75 px-2 text-2xs text-white hover:underline"
            href={media.source}
          >
            {media.credit}
          </a>
        </figcaption>
      </figure>
    );
  }
  if (children)
    return (
      <KnowledgeCover
        media={visual}
        credit={
          <a
            className="inline-flex items-center min-h-6 rounded-element bg-track-ring/75 px-2 text-2xs text-white hover:underline"
            href={media.source}
          >
            {media.credit}
          </a>
        }
      >
        {children}
      </KnowledgeCover>
    );
  return (
    <figure className={illustration ? 'knowledge-topic-motion m-0 min-w-0' : 'm-0 min-w-0'}>
      <div className={illustration ? 'knowledge-topic-illustration' : undefined}>{visual}</div>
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
