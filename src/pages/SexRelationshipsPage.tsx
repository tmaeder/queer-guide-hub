import { KnowledgeTopics } from '@/components/knowledge/KnowledgeTopics';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer, STICKY_RAIL_UNDER_HEADER } from '@/components/layout/PageContainer';
import { PageIntro } from '@/components/layout/PageIntro';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useMeta } from '@/hooks/useMeta';

const PHOTOGRAPHS = {
  'pride-play': {
    photographer: 'RDNE Stock project',
    source:
      'https://www.pexels.com/photo/woman-in-colorful-strip-shirt-carrying-woman-in-pink-hoodie-jacket-9086890/',
    height: 746,
  },
  'self-expression': {
    photographer: 'SLAYTINA',
    source:
      'https://www.pexels.com/photo/person-with-colorful-artistic-neon-wig-and-painted-skin-4991106/',
    height: 746,
  },
  'pride-colours': {
    photographer: 'Alexander Grey',
    source: 'https://www.pexels.com/photo/lgbt-flag-1317534/',
    height: 746,
  },
  'queer-joy': {
    photographer: 'Ketut Subiyanto',
    source: 'https://www.pexels.com/photo/two-men-laughing-4746157/',
    height: 560,
  },
  'pride-kiss': {
    photographer: 'RDNE Stock project',
    source:
      'https://www.pexels.com/photo/two-women-leaning-in-for-kiss-holding-rainbow-flag-10503608/',
    height: 560,
  },
  'love-balloons': {
    photographer: 'RDNE Stock project',
    source: 'https://www.pexels.com/photo/women-holding-yellow-and-pink-balloon-9088855/',
    height: 420,
  },
  'red-rope': {
    photographer: 'David Rado',
    source: 'https://www.pexels.com/photo/a-close-up-shot-of-a-knotted-rope-4021575/',
    height: 420,
  },
  'rainbow-hands': {
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/photo-of-persons-doing-holding-hands-3693920/',
    height: 560,
  },
} as const;

function ReadingPhoto({
  photo,
  alt,
  priority = false,
}: {
  photo: keyof typeof PHOTOGRAPHS;
  alt: string;
  priority?: boolean;
}) {
  const image = PHOTOGRAPHS[photo];
  const base = `/images/knowledge/sex-relationships/${photo}`;
  return (
    <figure className="m-0 min-w-0">
      <img
        src={`${base}-1120.webp`}
        srcSet={`${base}-640.webp 640w, ${base}-1120.webp 1120w`}
        sizes="(min-width: 1024px) 50vw, 100vw"
        width={1120}
        height={image.height}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        className="h-auto w-full rounded-container object-cover"
      />
      <figcaption className="mt-1 text-13 text-muted-foreground">
        <a
          href={image.source}
          className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          <bdi>{image.photographer} · Pexels</bdi>
        </a>
      </figcaption>
    </figure>
  );
}

export default function SexRelationshipsPage() {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const title = t('knowledge.sexRelationships', 'Sex & relationships');
  const lede = t('sexRelationships.lede');
  useMeta({
    title: t('sexRelationships.metaTitle'),
    description: lede,
    canonicalPath: '/tags/sex-relationships',
    selfCanonical: true,
  });

  const sections = [
    {
      id: 'well-being',
      links: ['libido', 'sexual-response-cycle', 'body-image'],
      category: 'sexual-health',
      photo: 'self-expression' as const,
    },
    {
      id: 'positions',
      links: ['missionary', 'doggy-style', 'side'],
      category: 'sex-positions',
      photo: 'pride-colours' as const,
    },
    {
      id: 'advice',
      links: ['communication', 'sexual-boundaries', 'masturbation'],
      category: 'practices-play',
      photo: 'queer-joy' as const,
    },
    {
      id: 'relationships',
      links: ['monogamy', 'polyamory', 'open-relationship'],
      category: 'relationship-structures',
      photo: 'pride-kiss' as const,
    },
    {
      id: 'toys',
      links: ['sex-toy', 'vibrator', 'dildo', 'strap-on'],
      category: 'gear-aesthetics',
      photo: 'love-balloons' as const,
    },
    {
      id: 'kink-bdsm',
      links: ['kink', 'bdsm', 'bondage', 'aftercare'],
      category: 'bdsm-power-exchange',
      photo: 'red-rope' as const,
    },
    {
      id: 'consent-safer-sex',
      links: ['consent', 'negotiation', 'sti-guide'],
      category: 'safer-sex',
      photo: 'rainbow-hands' as const,
    },
  ];

  function searchGlossary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('q') ?? '').trim();
    navigate(query ? `/tags?${new URLSearchParams({ q: query })}` : '/tags');
  }

  return (
    <>
      <KnowledgeHeader
        section="sex-relationships"
        compact
        intro={
          <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-12">
            <PageIntro title={title} lede={lede}>
              <form
                role="search"
                aria-label={t('sexRelationships.searchLabel')}
                onSubmit={searchGlossary}
                className="mt-6"
              >
                <label htmlFor="sex-relationships-search" className="block text-body font-bold">
                  {t('sexRelationships.searchLabel')}
                </label>
                <div className="mt-2 flex max-w-reading gap-2">
                  <Input
                    id="sex-relationships-search"
                    name="q"
                    type="search"
                    maxLength={200}
                    placeholder={t('sexRelationships.searchPlaceholder')}
                    className="min-h-11 min-w-0 flex-1 text-base md:text-base"
                  />
                  <Button type="submit" className="min-h-11">
                    {t('sexRelationships.search')}
                  </Button>
                </div>
              </form>
            </PageIntro>
            <ReadingPhoto
              photo="pride-play"
              alt={t('sexRelationships.photos.pride-play')}
              priority
            />
          </div>
        }
      />
      <PageContainer className="space-y-8 pt-6 md:space-y-12 md:pt-8">
        <nav
          aria-label={t('sexRelationships.topicsLabel')}
          className={`sticky ${STICKY_RAIL_UNDER_HEADER} z-20 border-b border-border bg-background py-2`}
        >
          <ul className="m-0 flex list-none gap-6 overflow-x-auto p-0">
            {sections.map((section) => (
              <li key={section.id} className="shrink-0">
                <a
                  href={`#${section.id}`}
                  className="inline-flex min-h-11 items-center text-body underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  {t(`sexRelationships.topics.${section.id}.title`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-heading`}
            className="scroll-mt-40 grid gap-6 border-b border-border pb-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12 md:pb-12"
          >
            <div>
              <h2 id={`${section.id}-heading`} className="font-display text-headline leading-tight">
                {t(`sexRelationships.topics.${section.id}.title`)}
              </h2>
              <p className="mt-4 max-w-reading text-body leading-relaxed text-muted-foreground">
                {t(`sexRelationships.topics.${section.id}.description`)}
              </p>
              <LocalizedLink
                to={`/tags/c/${section.category}`}
                className="mt-2 inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                {t(`sexRelationships.topics.${section.id}.browse`)}
              </LocalizedLink>
            </div>
            <div className="min-w-0 space-y-4">
              <ReadingPhoto
                photo={section.photo}
                alt={t(`sexRelationships.photos.${section.photo}`)}
              />
              <ul className="m-0 grid list-none gap-x-6 p-0 sm:grid-cols-2">
                {section.links.map((slug) => (
                  <li key={slug} className="border-b border-border">
                    <LocalizedLink
                      to={`/tags/${slug}`}
                      className="group flex min-h-14 items-center justify-between gap-4 rounded-element px-4 py-4 text-body font-bold text-foreground no-underline transition-colors hover:bg-muted hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    >
                      {t(`sexRelationships.entries.${slug}`)}
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-muted-foreground rtl:rotate-180"
                      >
                        <TransitIcon name="arrow-right" size={16} />
                      </span>
                    </LocalizedLink>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}

        <section
          aria-labelledby="related-health-heading"
          className="border-t border-border-hairline pt-8"
        >
          <h2 id="related-health-heading" className="font-display text-headline leading-tight">
            {t('sexRelationships.relatedTitle')}
          </h2>
          <p className="mt-4 max-w-reading text-body leading-relaxed text-muted-foreground">
            {t('sexRelationships.relatedDescription')}
          </p>
          <LocalizedLink
            to="/tags/health"
            className="mt-2 inline-flex min-h-11 items-center text-body font-bold underline underline-offset-4 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {t('sexRelationships.relatedLink')}
          </LocalizedLink>
        </section>
        <KnowledgeTopics section="sex-relationships" />
      </PageContainer>
    </>
  );
}
