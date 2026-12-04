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
}: {
  photo: EditorialPhoto;
  priority?: boolean;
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
          <ImageCredit credit={photo.credit} />
        </a>
        {photo.license && photo.licenseUrl && (
          <a
            href={photo.licenseUrl}
            className={`inline-flex min-h-11 items-center text-2xs text-muted-foreground underline-offset-4 hover:underline ${FOCUS}`}
          >
            {photo.license}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

export function KnowledgeSectionIntro({
  title,
  introduction,
  photo,
  primary,
  secondary,
  children,
}: {
  title: string;
  introduction: string;
  photo: EditorialPhoto;
  primary: { to: string; label: string };
  secondary?: { to: string; label: string };
  children?: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const destination = (to: string) => (to.startsWith('#') ? `${pathname}${search}${to}` : to);
  return (
    <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
      <div className="min-w-0 pb-2 lg:pb-10">
        <h1 className="m-0 max-w-reading text-balance font-display text-display leading-tight md:text-hero">
          {title}
        </h1>
        <p className="mt-6 max-w-reading text-balance text-title leading-relaxed md:text-headline">
          {introduction}
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <LocalizedLink
            to={
              primary.to.startsWith('#')
                ? { pathname, search, hash: primary.to }
                : destination(primary.to)
            }
            className={`inline-flex min-h-11 items-center gap-4 rounded-element bg-foreground px-6 py-4 font-bold text-background no-underline hover:opacity-85 ${FOCUS}`}
          >
            {primary.label}
            <TransitIcon name="arrow-right" size={20} className="shrink-0" />
          </LocalizedLink>
          {secondary && (
            <LocalizedLink
              to={
                secondary.to.startsWith('#')
                  ? { pathname, search, hash: secondary.to }
                  : destination(secondary.to)
              }
              className={`inline-flex min-h-11 items-center font-bold underline underline-offset-4 ${FOCUS}`}
            >
              {secondary.label}
            </LocalizedLink>
          )}
        </div>
        {children}
      </div>
      <KnowledgePhoto photo={photo} priority />
    </div>
  );
}

export function KnowledgeSectionLinks({ links }: { links: { to: string; label: string }[] }) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  return (
    <nav
      aria-label={t('knowledge.editorial.exploreSection', 'Explore this section')}
      className="rounded-panel bg-card p-6 md:p-8"
    >
      <h2 className="font-display text-headline leading-tight">
        {t('knowledge.editorial.exploreSection', 'Explore this section')}
      </h2>
      <ul className="mt-4 flex list-none flex-wrap gap-x-8 gap-y-2 p-0">
        {links.map((link) => (
          <li key={link.to}>
            <LocalizedLink
              to={link.to.startsWith('#') ? { pathname, search, hash: link.to } : link.to}
              className={`inline-flex min-h-11 items-center gap-4 font-bold no-underline underline-offset-4 hover:underline ${FOCUS}`}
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
