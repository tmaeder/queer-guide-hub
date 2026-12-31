import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Calendar,
  Flag,
  Film,
  LockKeyhole,
  MapPin,
  PartyPopper,
  PawPrint,
  Sparkles,
  Trophy,
  Users,
} from '@/components/icons';
import type { LucideIcon } from '@/components/icons';
import { CardHoverEffect } from '@/components/effects/CardHoverEffect';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { StationBadge } from '@/components/ui/StationBadge';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { TripAction } from '@/components/trips/TripAction';
import { iconSlug } from '@/components/icons';
import { Card } from '@/components/ui/card';
import { Image } from '@/components/ui/Image';
import { dateFnsLocaleFor } from '@/i18n/dateFnsLocale';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import {
  festivalDateSpan,
  festivalLengthDays,
  festivalPlace,
  festivalTiming,
  festivalTypeKey,
  type FestivalTypeKey,
} from '@/lib/festivals';
import type { Festival, FestivalEdition } from '@/hooks/useFestivals';
import { useFestivalTypeLabel } from './useFestivalTypeLabel';

const FESTIVAL_TYPE_ICON: Record<FestivalTypeKey, LucideIcon> = {
  pride: Flag,
  festival: Sparkles,
  fetish: LockKeyhole,
  bear: PawPrint,
  circuit: PartyPopper,
  film: Film,
  sports: Trophy,
  other: Users,
};

/**
 * One festival brand on the /festivals hub, showing its next edition.
 *
 * Card-overlay convention: the whole-card link is an absolutely-positioned
 * SIBLING of the card, never a wrapper (CLAUDE.md, axe nested-interactive).
 */
export const FestivalCard = memo(function FestivalCard({
  festival,
  edition,
  priority = false,
  datesUnannounced = false,
}: {
  festival: Festival;
  edition: FestivalEdition | null;
  datesUnannounced?: boolean;
  priority?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = dateFnsLocaleFor(i18n.language);
  const typeKey = festivalTypeKey(festival.festival_type);
  const typeLabel = useFestivalTypeLabel(typeKey);
  const image = resolveEntityImage('event', edition ?? null).url;
  const days = edition && !datesUnannounced ? festivalLengthDays(edition) : 0;
  const timing: ReturnType<typeof festivalTiming> =
    edition && !datesUnannounced ? festivalTiming(edition) : { kind: 'past' };
  const place = festivalPlace(festival, i18n.language);

  const chip =
    timing.kind === 'now'
      ? { label: t('festivals.card.now', 'On now'), ink: true }
      : timing.kind === 'soon'
        ? {
            label:
              timing.inDays === 1
                ? t('festivals.card.tomorrow', 'Tomorrow')
                : t('festivals.card.inDays', 'In {{count}} days', { count: timing.inDays }),
            ink: false,
          }
        : null;

  return (
    <CardHoverEffect className="h-full">
      <Card hoverable="group" className="flex h-full flex-col overflow-hidden">
        <Image
          src={image}
          alt=""
          aspect="card"
          imageRole="cover"
          frameClassName="has-[[data-fallback=station]]:grow"
          priority={priority}
          fallbackEntityType="event"
          fallbackIcon={FESTIVAL_TYPE_ICON[typeKey]}
          fallbackKey={festival.id}
        >
          {edition && !datesUnannounced && (
            <div className="absolute right-2 top-2 z-20 flex items-center rounded-element bg-background/90 shadow-soft">
              <TripAction
                intent={{
                  kind: 'add_entity',
                  entity: {
                    type: 'event',
                    id: edition.id,
                    name: festival.name,
                    start_date:
                      edition.date_status === 'projected' ? undefined : edition.start_date,
                    end_date: edition.date_status === 'projected' ? undefined : edition.end_date,
                    place_label: place,
                  },
                }}
                source="festival-card"
                variant="icon"
                stopPropagation
              />
              <FavoriteButton itemId={edition.id} type="event" size="tap" />
            </div>
          )}
          {chip && (
            <span
              className={
                chip.ink
                  ? 'absolute left-2 top-2 max-w-[calc(100%-7rem)] rounded-badge bg-foreground px-2 py-0.5 text-2xs font-bold uppercase tracking-wide text-background'
                  : 'absolute left-2 top-2 max-w-[calc(100%-7rem)] rounded-badge bg-background/90 px-2 py-0.5 text-2xs font-bold uppercase tracking-wide text-foreground'
              }
            >
              {chip.label}
            </span>
          )}
        </Image>
        <div
          className={
            image
              ? 'flex flex-1 flex-col justify-between px-4 pb-4 group-has-[[data-fallback=station]]/card:pt-4'
              : 'flex flex-col p-4'
          }
        >
          {image && (
            <StationBadge
              glyph={iconSlug(FESTIVAL_TYPE_ICON[typeKey]) ?? 'events'}
              className="-mt-8 mb-2"
            />
          )}
          <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            {typeLabel}
          </p>
          <h3 className="mt-1 break-words text-title font-bold leading-tight">{festival.name}</h3>
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-13 font-bold tabular-nums">
            <Calendar size={14} className="shrink-0" aria-hidden />
            <span>
              {datesUnannounced || !edition
                ? t('festivals.datesUnannounced', 'Dates unannounced')
                : festivalDateSpan(edition, locale, false, (month) =>
                    t('events.dateExpected', 'Expected {{month}}', { month }),
                  )}
            </span>
            {days > 1 && (
              <span className="font-normal text-muted-foreground">
                {' · '}
                {t('festivals.days', { count: days })}
              </span>
            )}
          </p>
          {datesUnannounced && edition && (
            <p className="mt-1 text-13 text-muted-foreground">
              {t('festivals.lastEdition', 'Latest edition: {{year}}', {
                year: edition.start_date.slice(0, 4),
              })}
            </p>
          )}
          {place && (
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-13 text-muted-foreground">
              <MapPin size={14} className="shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{place}</span>
            </p>
          )}
          <div className="flex items-center justify-between gap-2 pt-4 text-13 font-bold">
            <span>
              {!datesUnannounced && edition?.programme_size
                ? t('festivals.editionEvents', { count: edition.programme_size })
                : t('festivals.card.explore', 'Festival details')}
            </span>
            <ArrowRight size={16} aria-hidden className="shrink-0 rtl:rotate-180" />
          </div>
        </div>
      </Card>
      <LocalizedLink
        to={`/festivals/${festival.slug}`}
        aria-label={festival.name}
        className="absolute inset-0 z-10 rounded-container no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      />
    </CardHoverEffect>
  );
});
