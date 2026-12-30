import { useCulturalContext } from '@/hooks/useCulturalGraph';
import { culturalThemeFromContext } from '@/lib/cultural/themes';
import { CulturalContextRail } from '@/components/cultural/CulturalContextRail';
import { CulturalThemeProvider } from '@/components/cultural/CulturalThemeProvider';
import { GuideProse } from '@/components/guides/GuideProse';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowLeft, Clock, BookOpen } from '@/components/icons';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useGuide, questPhase, type GuideSection } from '@/hooks/useGuides';
import { useGuideReadTracker } from '@/hooks/useGuideReadTracker';
import { GuidePickBlock, GuideComparisonTable } from '@/components/guides/GuidePickBlock';
import { QuestModule } from '@/components/guides/QuestModule';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { resolveImageUrl } from '@/utils/resolveImageUrl';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { ShareMenu } from '@/components/share/ShareMenu';
import { guideVoice } from '@/lib/guideVoice';

function SectionPhoto({ photo }: { photo: unknown }) {
  if (!photo || typeof photo !== 'object') return null;
  const { src, href, alt, caption, credit } = photo as Record<string, unknown>;
  if (
    typeof src !== 'string' ||
    !/^\/images\/guides\/[a-z0-9-]+\.webp$/.test(src) ||
    typeof href !== 'string' ||
    !/^\/(personalities|history|tags|city)\/[a-z0-9-]+$/.test(href) ||
    typeof alt !== 'string' ||
    typeof caption !== 'string' ||
    typeof credit !== 'string'
  )
    return null;
  return (
    <figure className="mt-8">
      <LocalizedLink to={href} className="group block">
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="mx-auto max-h-[65vh] w-auto max-w-full rounded-container"
        />
        <span className="mt-4 block font-semibold group-hover:underline underline-offset-4">
          {caption} <span aria-hidden>→</span>
        </span>
      </LocalizedLink>
      <figcaption className="mt-1 text-13 text-muted-foreground">
        <a href="/images/guides/credits.txt" className="underline underline-offset-4">
          {credit}
        </a>
      </figcaption>
    </figure>
  );
}

function SectionBlock({ section }: { section: GuideSection }) {
  if (!section.body_md) return null;
  return section.kind === 'callout' ? (
    <aside className="rounded-container bg-muted/40 p-6">
      <GuideProse text={section.body_md} />
    </aside>
  ) : (
    <GuideProse text={section.body_md} />
  );
}

const GuideDetail = () => {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const navigate = useLocalizedNavigate();
  const { data, isLoading, error } = useGuide(slug);
  useGuideReadTracker(data?.guide.id);
  const { data: culturalContext = [] } = useCulturalContext('guide', data?.guide.id);

  useDetailMeta({
    status: isLoading ? 'loading' : error || !data ? 'notFound' : 'ready',
    notFoundTitle: t('guides.detail.notFound.title', 'Guide not found.'),
    title: data?.guide?.title ?? t('guides.detail.fallbackTitle', 'Guide'),
    description: data?.guide?.dek ?? undefined,
    canonicalPath: data?.guide ? `/guides/${data.guide.slug}` : undefined,
    ogType: 'article',
    jsonLd: data?.guide
      ? {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: data.guide.title,
          description: data.guide.dek ?? undefined,
          datePublished: data.guide.published_at ?? undefined,
          dateModified: data.guide.updated_at,
          author: { '@type': 'Organization', name: 'Queer Guide' },
        }
      : undefined,
  });

  if (isLoading) {
    return (
      <PageContainer>
        <div className="h-3 w-32 bg-muted animate-pulse rounded-badge mb-6" />
        <div className="h-12 w-3/4 bg-muted animate-pulse rounded-element mb-4" />
        <div className="h-6 w-2/3 bg-muted animate-pulse rounded-element" />
      </PageContainer>
    );
  }

  if (error || !data) {
    return (
      <PageContainer>
        <EmptyState
          icon={BookOpen}
          title={t('guides.detail.notFound.title', 'Guide not found.')}
          description={t(
            'guides.detail.notFound.description',
            'It may have been moved or unpublished.',
          )}
          primaryAction={{
            label: t('guides.detail.browseAll', 'Browse all guides'),
            onClick: () => navigate('/guides'),
          }}
        />
      </PageContainer>
    );
  }

  const { guide, sections } = data;
  const picks = data.picks.filter((p) => p.entity);
  const photos = guide.meta?.section_photos;
  const hero = resolveImageUrl({ imageUrl: guide.hero_image_path });
  const isQuest = guide.format === 'quest';
  const voice = guideVoice(guide);
  const lang = i18n.resolvedLanguage || i18n.language;
  const startPick = voice === 'support' ? picks[0] : undefined;
  const dateLabel = (iso: string) =>
    new Date(iso).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' });
  const phase = questPhase(guide);
  const showContents = !isQuest && picks.length >= 4;
  const formatLabel = isQuest
    ? t('guides.format.quest', 'Quest')
    : guide.format === 'list'
      ? t('guides.format.list', 'List')
      : t('guides.format.guide', 'Guide');

  const eyebrowParts = [formatLabel];
  if (guide.category) eyebrowParts.push(guide.category.replace(/_/g, ' '));
  if (!isQuest && guide.reading_time_min) {
    eyebrowParts.push(
      t('guides.card.minRead', '{{count}} min read').replace(
        '{{count}}',
        String(guide.reading_time_min),
      ),
    );
  }
  if (!isQuest && picks.length > 0) {
    eyebrowParts.push(
      picks.length === 1
        ? t('guides.detail.onePick', '1 pick')
        : t('guides.card.picks', '{{count}} picks').replace('{{count}}', String(picks.length)),
    );
  }
  if (isQuest && phase) {
    eyebrowParts.push(
      phase === 'active'
        ? t('guides.quest.liveNow', 'Live now')
        : phase === 'completed'
          ? t('guides.quest.completed', 'Completed')
          : t('guides.quest.scheduled', 'Scheduled'),
    );
  }

  return (
    <CulturalThemeProvider
      name={culturalContext[0]?.name ?? 'Queer Guide'}
      theme={culturalThemeFromContext(culturalContext)}
    >
      <article className="min-h-screen">
        <PageContainer as="header" flush size="reading" className="max-w-4xl py-4 md:py-8">
          <LocalizedLink
            to="/guides"
            className="inline-flex items-center gap-2 text-13 text-muted-foreground hover:text-foreground mb-8"
          >
            <ArrowLeft size={14} aria-hidden />
            {t('guides.detail.allGuides', 'All guides')}
          </LocalizedLink>

          <p className="text-xs2 uppercase tracking-[0.2em] text-muted-foreground mb-4">
            {eyebrowParts.join(' · ')}
          </p>
          <h1 className="mb-4 font-display text-headline leading-tight md:text-display">
            {guide.title}
          </h1>
          {guide.dek && (
            <p className="italic text-body-lg text-muted-foreground max-w-2xl">{guide.dek}</p>
          )}
          {/* Review date next to the title: a reader deciding whether to rely on
            a service list needs to know how fresh it is before reading it. */}
          <p className="mt-2 text-13 text-muted-foreground">
            {guide.last_verified_at
              ? t('guides.detail.sourcesCheckedOn', 'Sources checked {{date}}', {
                  date: dateLabel(guide.last_verified_at),
                })
              : t('guides.detail.updatedOn', 'Updated {{date}}', {
                  date: dateLabel(guide.updated_at),
                })}
          </p>
          {startPick?.entity && (
            <div className="mt-6 rounded-container bg-card p-4 shadow-soft">
              <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
                {t('guides.detail.startHere', 'Start here')}
              </p>
              <p className="mt-1 text-title font-bold">
                <LocalizedLink to={startPick.entity.href} className="underline underline-offset-4">
                  {startPick.entity.name}
                </LocalizedLink>
              </p>
              {startPick.entity.metaLine && (
                <p className="mt-1 text-13 text-muted-foreground">{startPick.entity.metaLine}</p>
              )}
              <p className="mt-2 text-13">
                <LocalizedLink to={startPick.entity.href} className="underline underline-offset-4">
                  {t('guides.detail.contactDetails', 'Contact details and services')}
                </LocalizedLink>
              </p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!isQuest && picks.length > 0 && (
              <a
                href="#guide-picks"
                className="inline-flex min-h-11 items-center gap-2 pe-2 text-sm font-semibold underline-offset-4 hover:underline"
              >
                <ArrowDown size={16} aria-hidden="true" />
                {voice === 'support'
                  ? t('guides.detail.viewProviders', 'Where to get help')
                  : t('guides.detail.viewPicks', 'See the picks')}
              </a>
            )}
            <ShareMenu
              url={window.location.href}
              title={guide.title}
              text={guide.dek ?? undefined}
              entity={{
                entity_table: 'guides',
                entity_id: guide.id,
                title: guide.title,
                subtitle: guide.dek ?? null,
                image_url: hero ?? null,
                path: `/guides/${guide.slug}`,
              }}
            />
            <AdminEditButton
              contentType="guides"
              contentId={guide.id}
              contentName={guide.title}
              currentData={guide as unknown as Record<string, unknown>}
              exportable
            />
          </div>
          {/* Longer guides get a compact index at the top so orientation arrives
            before the narrative. Short guides go straight to their picks. */}
          {showContents && (
            <nav
              aria-labelledby="guide-contents-heading"
              className="mt-6 rounded-container bg-muted/40 p-4"
            >
              <h2 id="guide-contents-heading" className="text-15 font-bold">
                {t('guides.detail.contents', 'Contents')}
              </h2>
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-13 sm:columns-2 sm:gap-8">
                {picks.map((pick, i) => (
                  <li key={pick.id} className="break-inside-avoid">
                    <a href={`#pick-${i + 1}`} className="underline underline-offset-4">
                      {pick.entity?.name}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
        </PageContainer>

        {/* A quest leads with the challenge and its progress; the intro and
          sections below are reference material. */}
        {isQuest && (
          <PageContainer flush className="max-w-4xl mb-16">
            <QuestModule guide={guide} />
          </PageContainer>
        )}

        {hero && (
          <PageContainer flush className="max-w-5xl mb-12">
            <div className="rounded-container overflow-hidden">
              <img
                src={hero}
                alt=""
                className="mx-auto h-auto max-h-[32rem] w-full object-contain"
              />
            </div>
          </PageContainer>
        )}

        {guide.intro_md && (
          <PageContainer as="section" flush size="reading" className="mb-16">
            <GuideProse text={guide.intro_md} />
          </PageContainer>
        )}

        {!isQuest && picks.length === 0 && (
          <PageContainer flush size="reading" className="mb-12">
            <p role="status">
              {t(
                'guides.noVerifiedPicks',
                'Recommendations are being reviewed. Check back for an updated selection.',
              )}
            </p>
          </PageContainer>
        )}

        {sections.length > 0 && (
          <PageContainer as="section" flush size="reading" className="mb-16 space-y-10">
            {sections.map((s) => (
              <div key={s.id}>
                <SectionBlock section={s} />
                {photos && typeof photos === 'object' ? (
                  <SectionPhoto photo={(photos as Record<string, unknown>)[s.id]} />
                ) : null}
              </div>
            ))}
          </PageContainer>
        )}

        {picks.length > 0 && (
          <PageContainer
            as="section"
            flush
            id="guide-picks"
            tabIndex={-1}
            className="max-w-5xl space-y-16 scroll-mt-28"
          >
            {picks.map((pick, i) => (
              <GuidePickBlock key={pick.id} pick={pick} index={i} voice={voice} />
            ))}
          </PageContainer>
        )}

        {guide.format === 'guide' && (
          <PageContainer flush>
            <GuideComparisonTable picks={picks} voice={voice} />
          </PageContainer>
        )}

        {guide.selection_method && (
          <PageContainer as="section" flush size="reading" className="my-16 space-y-4">
            <h2 className="text-heading-sm">{t('guides.method', 'How we selected these')}</h2>
            <GuideProse text={guide.selection_method} />
          </PageContainer>
        )}
        {/* The header already states the update date when no source check is
          recorded; repeat it here only when it is a second, different fact. */}
        {guide.last_verified_at && (
          <PageContainer as="footer" flush size="reading" className="my-16 pt-8">
            <p className="inline-flex items-center gap-2 text-13 text-muted-foreground">
              <Clock size={14} aria-hidden />
              {t('guides.detail.lastUpdated', 'Last updated')} {dateLabel(guide.updated_at)}
            </p>
          </PageContainer>
        )}
        {culturalContext.length > 0 && (
          <PageContainer>
            <CulturalContextRail context={culturalContext} />
          </PageContainer>
        )}
      </article>
    </CulturalThemeProvider>
  );
};

export default GuideDetail;
