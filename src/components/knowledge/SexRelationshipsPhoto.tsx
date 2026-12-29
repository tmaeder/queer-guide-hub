import type { ReactNode } from 'react';
import { KnowledgeCover } from './KnowledgeSectionIntro';
import { SEX_RELATIONSHIP_PHOTOGRAPHS } from '@/lib/sexRelationshipPhotos';

export function SexRelationshipsPhoto({
  photo,
  alt,
  children,
  priority = false,
  sizes = '(min-width: 1024px) 50vw, 100vw',
}: {
  photo: keyof typeof SEX_RELATIONSHIP_PHOTOGRAPHS;
  alt: string;
  children?: ReactNode;
  priority?: boolean;
  sizes?: string;
}) {
  const image = SEX_RELATIONSHIP_PHOTOGRAPHS[photo];
  const base = `/images/knowledge/sex-relationships/${photo}`;
  const visual = (
    <img
      src={`${base}-1120.webp`}
      srcSet={`${base}-320.webp 320w, ${base}-640.webp 640w, ${base}-1120.webp 1120w`}
      sizes={sizes}
      width={1120}
      height={image.height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      className={
        children
          ? 'absolute inset-0 -z-20 h-full w-full object-cover'
          : 'h-auto w-full rounded-container object-cover'
      }
    />
  );
  if (children)
    return (
      <KnowledgeCover
        media={visual}
        credit={
          <a
            className="inline-flex items-center min-h-6 rounded-element bg-track-ring/75 px-2 text-2xs text-white hover:underline"
            href={image.source}
            aria-label={`${image.photographer} · ${image.platform}`}
          >
            <bdi>{image.photographer}</bdi>
          </a>
        }
      >
        {children}
      </KnowledgeCover>
    );
  return (
    <figure className="m-0 min-w-0">
      {visual}
      <figcaption className="mt-1 text-13 text-muted-foreground">
        <a
          href={image.source}
          aria-label={`${image.photographer} · ${image.platform}`}
          className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          <bdi>{image.photographer}</bdi>
        </a>
      </figcaption>
    </figure>
  );
}
