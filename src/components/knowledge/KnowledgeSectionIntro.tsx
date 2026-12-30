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
        frameClassName={photo.portrait ? 'aspect-[2/3] max-w-sm mx-auto' : 'aspect-[3/2]'}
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

export const COVER_CONTENT = 'min-w-0 break-words text-white';

export function KnowledgeCover({
  cover,
  media,
  credit,
  children,
}: { children: ReactNode } & (
  | { cover: EditorialPhoto; media?: never; credit?: never }
  | { cover?: never; media: ReactNode; credit: ReactNode }
)) {
  const portrait = cover?.portrait;
  // Some article URLs cached the HTML fallback before the photos went live.
  const photoVersion = cover?.file.startsWith('articles/') ? '?v=2' : '';
  return (
    <figure
      className={`knowledge-cover m-0 grid items-center gap-6 rounded-panel bg-track-ring p-4 text-white md:p-8 lg:gap-10 ${portrait ? 'md:grid-cols-[1fr_32%]' : 'lg:grid-cols-2'}`}
    >
      {children}
      <div
        className={`min-w-0 ${portrait ? 'mx-auto w-full max-w-[14rem] md:max-w-xs' : 'order-first lg:order-none'}`}
      >
        {cover ? (
          <Image
            src={`/images/knowledge/${cover.file}.webp${photoVersion}`}
            alt={cover.alt}
            aspect="auto"
            className="h-auto"
            frameClassName={
              portrait
                ? 'aspect-[2/3]'
                : cover.file.startsWith('articles/')
                  ? 'bg-transparent'
                  : 'aspect-[3/2]'
            }
            rounded="container"
            imageRole="hero"
            priority
            sizes="(min-width: 1024px) 48vw, 100vw"
            fallbackEntityType="default"
            fallbackKey={cover.file}
          />
        ) : (
          media
        )}
      </div>
      <figcaption className="col-span-full -mt-4 flex flex-wrap justify-end gap-x-2 text-white empty:hidden lg:-mt-8">
        {cover ? (
          <>
            <a
              href={cover.source}
              className="inline-flex min-h-6 items-center underline-offset-4 hover:underline"
            >
              <ImageCredit credit={cover.credit} className="text-white" />
            </a>
            {cover.license && cover.licenseUrl && (
              <a
                href={cover.licenseUrl}
                className="inline-flex min-h-6 items-center text-2xs hover:underline"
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
