import { useMemo, useState } from 'react';
import { useTranslation, type TFunction } from 'react-i18next';
import { Calendar, MapPin, Star } from '@/components/icons';
import { cn } from '@/lib/utils';
import {
  isPrideDateEstimated,
  isPrideDateProjected,
  prideMonthDay,
  prideStartLabel,
} from '@/lib/prideCalendarDates';
import type { PrideCalendarEvent } from '@/hooks/usePrideCalendar';

interface PrideUpNextProps {
  events: PrideCalendarEvent[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  limit?: number;
}

/**
 * relativeDateLabel — pure: takes the i18n t() so the component can pass its
 * translation function in. Test code may pass a stub.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper colocated with consumer; tests import it directly.
export function relativeDateLabel(
  iso: string,
  now: number = Date.now(),
  t?: TFunction | ((key: string, vars?: Record<string, unknown>) => string),
): string {
  const days = Math.round((new Date(iso).getTime() - now) / 86_400_000);
  const tr = (key: string, vars?: Record<string, unknown>) =>
    t
      ? (t as (k: string, v?: Record<string, unknown>) => string)(`pride.upNext.${key}`, vars)
      : fallback(key, vars);
  if (days < 0) return tr('past');
  if (days === 0) return tr('today');
  if (days === 1) return tr('tomorrow');
  if (days < 7) return tr('inDays', { count: days });
  if (days < 30) return tr('inWeeks', { count: Math.round(days / 7) });
  if (days < 365) return tr('inMonths', { count: Math.round(days / 30) });
  return tr('inYears', { count: Math.round(days / 365) });
}

function fallback(key: string, vars?: Record<string, unknown>): string {
  if (key === 'past') return 'Past';
  if (key === 'today') return 'Today';
  if (key === 'tomorrow') return 'Tomorrow';
  if (key === 'inDays') return `In ${vars?.count} days`;
  if (key === 'inWeeks') return `In ${vars?.count} weeks`;
  if (key === 'inMonths') return `In ${vars?.count} months`;
  return `In ${vars?.count}y`;
}

export function PrideUpNext({ events, selectedId, onSelect, limit = 8 }: PrideUpNextProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language || 'en';
  const expectedMonth = (month: string) =>
    t('events.dateExpected', 'Expected {{month}}', { month });
  // Pin "now" once per mount so the upcoming list is stable across renders.
  const [now] = useState(() => Date.now());
  const upcoming = useMemo(() => {
    return events
      .filter((e) => new Date(e.start_date).getTime() >= now - 86_400_000)
      .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())
      .slice(0, limit);
  }, [events, limit, now]);

  if (upcoming.length === 0) return null;

  return (
    <section aria-labelledby="upnext-heading">
      <div className="flex items-baseline justify-between mb-4">
        <h2 id="upnext-heading" className="text-title font-medium">
          {t('pride.upNext.title')}
        </h2>
        <span className="text-xs2 text-muted-foreground">{t('pride.upNext.subtitle')}</span>
      </div>
      <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin -mx-2 px-2 snap-x">
        {upcoming.map((e) => {
          const isSelected = selectedId === e.id;
          const projected = isPrideDateProjected(e);
          const date = prideMonthDay(e, locale);
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => onSelect?.(isSelected ? null : e.id)}
              aria-pressed={isSelected}
              className={cn(
                'snap-start min-h-11 shrink-0 w-[240px] p-4 text-left rounded-container bg-background shadow-soft transition-all',
                isSelected
                  ? 'bg-surface-container'
                  : 'hover:-translate-y-0.5 hover:shadow-soft-hover',
              )}
            >
              <div className="flex items-center justify-between text-xs2 uppercase tracking-label text-muted-foreground mb-2">
                <span>{projected ? null : relativeDateLabel(e.start_date, now, t)}</span>
                {e.is_featured && (
                  <Star
                    className="size-3 fill-foreground text-foreground"
                    aria-label={t('pride.featured')}
                  />
                )}
              </div>
              <div className="flex items-baseline gap-2 mb-2">
                {date ? (
                  <>
                    <span className="text-display leading-none font-medium tabular-nums">
                      {date.day}
                    </span>
                    <span className="text-title text-muted-foreground leading-none">
                      {date.month}
                    </span>
                  </>
                ) : (
                  <span className="text-title text-muted-foreground leading-none">
                    {prideStartLabel(e, locale, expectedMonth)}
                  </span>
                )}
              </div>
              {/* Title is plain text: the card is a select-toggle that opens the
                inline detail panel — a nested <Link> here made the button contain
                a focusable descendant (axe nested-interactive) and the tiny link
                failed target-size. Navigation lives in the detail panel. */}
              <p className="text-sm font-medium leading-tight mb-1 line-clamp-2">{e.title}</p>
              <p className="flex items-center gap-1 text-xs2 text-muted-foreground">
                <MapPin className="size-3" />
                {[e.city, e.country].filter(Boolean).join(', ')}
              </p>
              {isPrideDateEstimated(e) && (
                <p className="mt-2 inline-flex items-center gap-1 text-2xs text-muted-foreground">
                  <Calendar className="size-3" /> {t('pride.estimated')}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
