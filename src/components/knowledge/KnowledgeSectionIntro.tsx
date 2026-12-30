import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import type { EditorialPhoto } from '@/config/knowledgeEditorial';

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

export function KnowledgePhoto({
  photo,
  priority = false,
  onColor = false,
}: {
  photo: EditorialPhoto;
  priority?: boolean;
  onColor?: boolean;
}) {
  return (
    <figure className="m-0 min-w-0">
      <Image
        src={`/images/knowledge/${photo.file}.webp`}
        alt={photo.alt}
        aspect="auto"
        frameClassName="aspect-[4/3]"
        rounded="container"
        imageRole={priority ? 'hero' : 'cover'}
        objectPosition={photo.position}
        priority={priority}
        sizes="(min-width: 1024px) 48vw, 100vw"
        fallbackEntityType="default"
        fallbackKey={photo.file}
      />
      <figcaption className="flex flex-wrap items-center gap-x-2">
        <a
          href={photo.source}
          className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${FOCUS}`}
        >
          <ImageCredit credit={photo.credit} className={onColor ? 'text-black' : undefined} />
        </a>
        {photo.license && photo.licenseUrl && (
          <a
            href={photo.licenseUrl}
            className={`inline-flex min-h-11 items-center text-2xs ${onColor ? 'text-black' : 'text-muted-foreground'} underline-offset-4 hover:underline ${FOCUS}`}
          >
            {photo.license}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

export const COVER_CONTENT =
  'min-w-0 px-4 pb-14 pt-48 text-white sm:px-8 md:w-2/3 md:py-16 lg:w-3/5 lg:px-12 lg:py-20';

export function KnowledgeCover({
  cover,
  media,
  credit,
  children,
}: { children: ReactNode } & (
  | { cover: EditorialPhoto; media?: never; credit?: never }
  | { cover?: never; media: ReactNode; credit: ReactNode }
)) {
  return (
    <figure className="knowledge-cover m-0 relative isolate overflow-hidden rounded-panel bg-track-ring">
      {cover ? (
        <Image
          src={`/images/knowledge/${cover.file}.webp`}
          alt={cover.alt}
          aspect="auto"
          frameClassName="absolute inset-0 -z-20"
          rounded="container"
          objectPosition={cover.position ?? '50% 32%'}
          imageRole="hero"
          priority
          sizes="100vw"
          fallbackEntityType="default"
          fallbackKey={cover.file}
        />
      ) : (
        media
      )}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-linear-to-t from-track-ring/95 via-track-ring/50 to-transparent md:bg-linear-to-r md:from-track-ring/90 md:via-track-ring/65 md:via-50% md:to-transparent rtl:md:bg-linear-to-l"
      />
      {children}
      <figcaption className="relative -mt-10 flex flex-wrap justify-end gap-x-2 px-4 pb-4">
        {cover ? (
          <>
            <a
              href={cover.source}
              className="inline-flex min-h-6 items-center rounded-element bg-track-ring/75 px-2 text-white underline-offset-4 hover:underline"
            >
              <ImageCredit credit={cover.credit} className="text-white" />
            </a>
            {cover.license && cover.licenseUrl && (
              <a
                href={cover.licenseUrl}
                className="inline-flex min-h-6 items-center rounded-element bg-track-ring/75 px-2 text-2xs text-white hover:underline"
              >
                {cover.license}
              </a>
            )}
          </>
        ) : (
          credit
        )}
      </figcaption>
    </figure>
  );
}

export function KnowledgeSectionIntro({
  title,
  introduction,
  photo,
  media,
  primary,
  secondary,
  children,
}: {
  title: string;
  introduction: string;
  primary: { to: string; label: string };
  secondary?: { to: string; label: string };
  children?: ReactNode;
} & ({ photo: EditorialPhoto; media?: never } | { photo?: never; media: ReactNode })) {
  const { pathname, search } = useLocation();
  const destination = (to: string) => (to.startsWith('#') ? { pathname, search, hash: to } : to);
  const reading = (
    <div className={photo ? COVER_CONTENT : 'min-w-0 p-4 md:p-8'}>
      <h1 className="m-0 break-words text-balance font-sans text-headline font-bold leading-tight tracking-tight sm:text-display xl:text-hero">
        {title}
      </h1>
      <p className="mt-4 max-w-reading text-pretty text-body leading-relaxed md:text-body-lg">
        {introduction}
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <LocalizedLink
          to={destination(primary.to)}
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-element bg-white px-4 py-4 text-15 font-bold text-black no-underline underline-offset-4 hover:underline sm:px-6"
        >
          {primary.label}
          <TransitIcon name="arrow-right" size={20} className="shrink-0 rtl:rotate-180" />
        </LocalizedLink>
        {secondary && (
          <LocalizedLink
            to={destination(secondary.to)}
            className="inline-flex min-h-11 max-w-full items-center font-bold text-current underline underline-offset-4"
          >
            {secondary.label}
          </LocalizedLink>
        )}
      </div>
    </div>
  );
  return (
    <div className="knowledge-section-intro grid min-w-0 gap-4">
      {photo ? (
        <KnowledgeCover cover={photo}>{reading}</KnowledgeCover>
      ) : (
        <div className="grid min-w-0 items-center gap-4 overflow-hidden rounded-panel bg-card lg:grid-cols-2">
          {reading}
          <div className="min-w-0">{media}</div>
        </div>
      )}
      {children && (
        <div className="knowledge-section-search min-w-0 rounded-panel bg-card p-4 md:px-8">
          {children}
        </div>
      )}
    </div>
  );
}

export function KnowledgeSectionLinks({ links }: { links: { to: string; label: string }[] }) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  return (
    <nav
      aria-label={t('knowledge.editorial.exploreSection', 'Explore this section')}
      className="flex flex-wrap items-center gap-x-8 rounded-panel bg-card px-4 py-2 md:px-8"
    >
      <h2 className="font-sans text-title font-bold leading-tight tracking-tight">
        {t('knowledge.editorial.exploreSection', 'Explore this section')}
      </h2>
      <ul className="m-0 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
        {links.map((link) => (
          <li key={link.to}>
            <LocalizedLink
              to={link.to.startsWith('#') ? { pathname, search, hash: link.to } : link.to}
              className="inline-flex min-h-11 items-center gap-4 font-bold text-foreground no-underline underline-offset-4 hover:underline"
            >
              {link.label}
              <TransitIcon name="arrow-right" size={16} />
            </LocalizedLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
