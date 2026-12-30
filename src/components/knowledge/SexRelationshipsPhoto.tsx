import { SEX_RELATIONSHIP_PHOTOGRAPHS } from '@/lib/sexRelationshipPhotos';

export function SexRelationshipsPhoto({
  photo,
  alt,
  priority = false,
  sizes = '(min-width: 1024px) 50vw, 100vw',
}: {
  photo: keyof typeof SEX_RELATIONSHIP_PHOTOGRAPHS;
  alt: string;
  priority?: boolean;
  sizes?: string;
}) {
  const image = SEX_RELATIONSHIP_PHOTOGRAPHS[photo];
  const base = `/images/knowledge/sex-relationships/${photo}`;
  return (
    <figure className="m-0 min-w-0">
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
        className="h-auto w-full rounded-container object-contain"
      />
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
