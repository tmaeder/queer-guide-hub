import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Clock, Flag } from '@/components/icons';
import { resolveImageUrl } from '@/utils/resolveImageUrl';
import { ExternalImg } from '@/components/ui/ExternalImg';
import { StationPlate } from '@/components/ui/StationPlate';
import { StationBadge } from '@/components/ui/StationBadge';
import { guideGlyph } from '@/lib/cardGlyphs';
import type { GuideFormat } from '@/hooks/useGuides';
import type { GuideBoostReason } from '@/hooks/useRecommendedGuides';

/**
 * Card for the unified guides family (guide / list / quest). Successor of
 * EditorialGuideCard — base path is always /guides, the eyebrow is
 * format-aware, and quests show their window state.
 */

export interface GuideCardSummary {
  id: string;
  format: GuideFormat;
  slug: string;
  title: string;
  dek: string | null;
  hero_image_path: string | null;
  category: string | null;
  reading_time_min: number | null;
  pick_count: number;
  starts_at?: string | null;
  ends_at?: string | null;
  boost_reason?: GuideBoostReason | null;
}

function WhyChip({ reason }: { reason: GuideBoostReason }) {
  const { t } = useTranslation();
  const label: Record<GuideBoostReason, string> = {
    home_city: t('guides.boost.homeCity', 'Near you'),
    interest: t('guides.boost.interest', 'Matches your interests'),
    category_affinity: t('guides.boost.categoryAffinity', 'Picks for you'),
    featured: t('guides.boost.featured', 'Editor’s pick'),
    continue_reading: t('guides.boost.continueReading', 'Continue reading'),
    active_quest: t('guides.boost.activeQuest', 'Quest live now'),
  };
  return (
    <span className="inline-flex items-center gap-2 rounded-badge px-2 py-1 text-2xs uppercase tracking-wide text-muted-foreground bg-surface-container">
      <span aria-hidden className="size-[6px] rounded-full bg-foreground" />
      {label[reason]}
    </span>
  );
}

function questWindowLabel(
  starts_at: string | null | undefined,
  ends_at: string | null | undefined,
  t: (k: string, f: string) => string,
): string | null {
  if (!starts_at || !ends_at) return null;
  const now = Date.now();
  if (now < new Date(starts_at).getTime()) return t('guides.quest.startsSoon', 'Starts soon');
  if (now > new Date(ends_at).getTime()) return t('guides.quest.ended', 'Ended');
  return t('guides.quest.liveNow', 'Live now');
}

function Eyebrow({ guide }: { guide: GuideCardSummary }) {
  const { t } = useTranslation();
  const formatLabel: Record<GuideFormat, string> = {
    guide: t('guides.format.guide', 'Guide'),
    list: t('guides.format.list', 'List'),
    quest: t('guides.format.quest', 'Quest'),
  };
  const parts: string[] = [formatLabel[guide.format]];
  if (guide.category) parts.push(guide.category.replace(/_/g, ' '));
  if (guide.format === 'quest') {
    const w = questWindowLabel(guide.starts_at, guide.ends_at, t);
    if (w) parts.push(w);
  } else if (guide.reading_time_min) {
    parts.push(
      t('guides.card.minRead', '{{count}} min read').replace(
        '{{count}}',
        String(guide.reading_time_min),
      ),
    );
  }
  return (
    <p className="flex flex-wrap gap-1.5 text-2xs uppercase tracking-label text-muted-foreground">
      {parts.map((p) => (
        <span key={p} className="rounded-element bg-muted px-2 py-1">
          {p}
        </span>
      ))}
    </p>
  );
}

interface GuideCardProps {
  guide: GuideCardSummary;
  size?: 'default' | 'hero';
  priority?: boolean;
}

export const GuideCard = memo(function GuideCard({
  guide,
  size = 'default',
  priority = false,
}: GuideCardProps) {
  const { t } = useTranslation();
  const hero = resolveImageUrl({ imageUrl: guide.hero_image_path });
  const [heroFailed, setHeroFailed] = useState(false);
  const isHero = size === 'hero';
  const detailUrl = `/guides/${guide.slug}`;
  const isQuest = guide.format === 'quest';
  const hasHero = Boolean(hero) && !heroFailed;
  const glyph = guideGlyph(guide.category, guide.format, guide.title);

  return (
    <article
      className={
        isHero
          ? 'col-span-12 grid grid-cols-12 gap-6 rounded-container overflow-hidden bg-card'
          : 'group group/card flex flex-col rounded-container overflow-hidden bg-card shadow-soft'
      }
    >
      <LocalizedLink
        to={detailUrl}
        className={
          isHero
            ? 'col-span-12 md:col-span-7 relative block aspect-[16/10] md:aspect-auto bg-muted'
            : 'relative block aspect-[16/9] overflow-hidden bg-muted'
        }
        aria-label={`${t('guides.card.open', 'Open guide:')} ${guide.title}`}
      >
        {hasHero ? (
          <ExternalImg
            cfWidth={isHero ? 1280 : 800}
            sizes={
              isHero
                ? '(max-width: 768px) 100vw, 60vw'
                : '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 400px'
            }
            src={hero}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            // A guide's `hero_image_path` is frequently a MERCHANT CDN url —
            // "Pride briefs" points at a 300x300 webp on supergayunderwear.com
            // — and those hotlink-block or 404 without warning. Chrome then
            // paints its torn-page glyph even with `alt=""`, so the one card in
            // the family that HAD a picture rendered worse than the ten that
            // didn't. Same failure `BrandMark` hit with mirrored logos: the
            // fallback has to be armed on `onError`, not just on a null field.
            onError={() => setHeroFailed(true)}
            className="absolute inset-0 size-full object-cover transition-transform duration-slow group-hover:scale-[1.025] motion-reduce:scale-100"
          />
        ) : (
          // Drawn, not captioned. This branch is the common case, not the edge:
          // 13 of the 14 guides carry no `hero_image_path`. It used to draw the
          // guide's picks as stops on a line; it now draws the same station
          // plate as every other card, with the guide's category mark in the
          // disc — the pick count is still in the footer.
          <div className="absolute inset-0">
            <StationPlate theme="default" fallbackKey={guide.id} icon={glyph} />
          </div>
        )}
      </LocalizedLink>

      <div
        className={
          isHero
            ? 'col-span-12 md:col-span-5 flex flex-col gap-4 p-8'
            : hasHero
              ? 'flex flex-1 flex-col gap-4 px-6 pb-6'
              : 'flex flex-1 flex-col gap-4 p-6'
        }
      >
        {/* A photo card carries the category's mark on the seam; the plate
            already draws it when there is no photo. */}
        {!isHero && hasHero && <StationBadge glyph={glyph} className="-mt-8" />}
        <Eyebrow guide={guide} />
        <h3 className={isHero ? 'text-headline leading-tight' : 'text-title leading-tight'}>
          <LocalizedLink to={detailUrl} className="no-underline hover:underline underline-offset-4">
            {guide.title}
          </LocalizedLink>
        </h3>
        {guide.dek && <p className="italic text-body-lg text-muted-foreground">{guide.dek}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          <span className="inline-flex items-center gap-1.5 rounded-element bg-muted px-2 py-1 text-13 text-muted-foreground">
            {isQuest ? <Flag size={14} aria-hidden /> : <Clock size={14} aria-hidden />}
            {isQuest
              ? t('guides.card.communityQuest', 'Community quest')
              : t('guides.card.picks', '{{count}} picks').replace(
                  '{{count}}',
                  String(guide.pick_count),
                )}
          </span>
          {guide.boost_reason && <WhyChip reason={guide.boost_reason} />}
        </div>
      </div>
    </article>
  );
});
