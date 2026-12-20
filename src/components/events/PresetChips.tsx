/* eslint-disable react-refresh/only-export-components -- intentionally co-locates helpers/constants with the primary component */

import { useTranslation } from 'react-i18next';
import {
  MapPin,
  Sparkles,
  Ticket,
  Flag,
  CalendarDays,
  Moon,
  CalendarRange,
  Plus,
} from '@/components/icons';
import { cn } from '@/lib/utils';
import { FilterChip } from '@/components/transit/FilterChip';

export type EventPresetId =
  | 'tonight'
  | 'this-weekend'
  | 'next-7-days'
  | 'near-me'
  | 'pride'
  | 'free'
  | 'featured'
  | 'new-this-week';

export interface EventPreset {
  id: EventPresetId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

/** The presets /events counts (useEventWindowCounts), and so reserves a slot for. */
export const COUNTED_PRESETS = ['tonight', 'this-weekend', 'next-7-days', 'pride'] as const;
export type CountedPresetId = (typeof COUNTED_PRESETS)[number];

interface PresetChipsProps {
  active: EventPresetId | null;
  onSelect: (preset: EventPresetId | null) => void;
  disabled?: EventPresetId[];
  /**
   * How many events each preset would return. Where a count is supplied it is
   * shown on the chip, and a zero count disables it.
   *
   * This exists because the corpus is thin: 253 future events in total, 10 in
   * the next seven days. "Tonight" was a live, clickable promise that resolved
   * to an empty grid for virtually every visitor — which reads as "the scene is
   * dead here" rather than "we have no listings". Showing the number turns a
   * broken promise into an honest one, and costs a `head: true` count.
   */
  counts?: Partial<Record<EventPresetId, number>>;
  /**
   * Rendered after the tabs, inside the SAME scroll container but OUTSIDE the
   * `role="tablist"` — a `role="tab"` sibling is the only thing allowed in
   * there. Lets the page hang a non-preset toggle (past events) on the end of
   * this row instead of spending a whole extra line on it.
   */
  trailing?: React.ReactNode;
  compact?: boolean;
  /**
   * Presets whose count is still on its way. Each keeps a 4-digit slot from the
   * first paint, so a count arriving does not widen its chip and push every
   * chip after it sideways (a layout shift on /events).
   */
  reserveCountFor?: readonly EventPresetId[];
}

export function PresetChips({
  active,
  onSelect,
  disabled = [],
  counts,
  trailing,
  compact = false,
  reserveCountFor = [],
}: PresetChipsProps) {
  const { t } = useTranslation();

  const presets: EventPreset[] = [
    { id: 'tonight', label: t('pages.events.preset.tonight', 'Tonight'), icon: Moon },
    {
      id: 'this-weekend',
      label: t('pages.events.preset.thisWeekend', 'This weekend'),
      icon: CalendarDays,
    },
    {
      id: 'next-7-days',
      label: t('pages.events.preset.next7Days', 'Next 7 days'),
      icon: CalendarRange,
    },
    { id: 'near-me', label: t('pages.events.preset.nearMe', 'Near me'), icon: MapPin },
    { id: 'pride', label: t('pages.events.preset.pride', 'Pride season'), icon: Flag },
    { id: 'free', label: t('pages.events.preset.free', 'Free'), icon: Ticket },
    { id: 'featured', label: t('pages.events.preset.featured', 'Featured'), icon: Sparkles },
    {
      id: 'new-this-week',
      label: t('pages.events.preset.newThisWeek', 'New this week'),
      icon: Plus,
    },
  ];

  return (
    // One scrollable LINE, never `flex-wrap`. This row sits in the sticky
    // control band, so a second line is subtracted from every screen of results
    // for the whole session — the same reason /cities pinned its tier chips to
    // one line. The chips are `h-8` square-cornered ink boxes (FilterChip's DNA)
    // rather than the pre-rebrand `rounded-full py-2` pills, which stood 44px
    // tall and carried a radius the subway-map system had already retired.
    <div
      className={cn(
        'flex min-w-0 items-center gap-2 overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        compact ? '' : '-mx-4 -my-2 px-4 py-4 scroll-px-4',
      )}
    >
      <div
        className="flex shrink-0 gap-2"
        role="tablist"
        aria-label={t('pages.events.preset.label', 'Quick filters')}
      >
        {presets.map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          const count = counts?.[id];
          // A preset that can only return an empty grid is not a filter, it is a
          // dead end. Disable it rather than letting the reader discover that by
          // clicking — but never hide it, so the absence stays visible and
          // legible as thin coverage rather than a missing feature.
          const isDisabled = disabled.includes(id) || count === 0;
          return (
            <FilterChip
              key={id}
              role="tab"
              aria-pressed={undefined}
              aria-selected={isActive}
              active={isActive}
              disabled={isDisabled}
              onClick={() => onSelect(isActive ? null : id)}
              className={cn(
                'snap-start',
                isDisabled &&
                  'cursor-not-allowed opacity-50 shadow-none hover:bg-card hover:text-foreground',
              )}
              label={
                <>
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                  {typeof count === 'number' ? (
                    <span
                      className={cn(
                        'tabular-nums opacity-70',
                        reserveCountFor.includes(id) && 'min-w-[4ch]',
                      )}
                    >
                      {count}
                    </span>
                  ) : reserveCountFor.includes(id) ? (
                    <span aria-hidden className="min-w-[4ch]" data-count-slot />
                  ) : null}
                </>
              }
            />
          );
        })}
      </div>
      {trailing}
    </div>
  );
}

export function getPresetDateRange(id: EventPresetId): { start: Date; end: Date } | null {
  const now = new Date();
  if (id === 'tonight') {
    // From now (or 18:00 if earlier) through 06:00 tomorrow
    const start = new Date(now);
    if (start.getHours() < 18) start.setHours(18, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    end.setHours(6, 0, 0, 0);
    return { start, end };
  }
  if (id === 'this-weekend') {
    const day = now.getDay();
    const friday = new Date(now);
    // On Saturday or Sunday "this weekend" is the one already under way, not
    // the next one: step back to its Friday instead of forward a week.
    friday.setDate(now.getDate() + (day === 6 ? -1 : day === 0 ? -2 : (5 - day + 7) % 7));
    friday.setHours(0, 0, 0, 0);
    const sunday = new Date(friday);
    sunday.setDate(friday.getDate() + 2);
    sunday.setHours(23, 59, 59, 999);
    return { start: friday, end: sunday };
  }
  if (id === 'next-7-days') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  if (id === 'pride') {
    const year = now.getFullYear();
    const start = new Date(year, 5, 1, 0, 0, 0, 0);
    const end = new Date(year, 6, 31, 23, 59, 59, 999);
    if (now > end) {
      return { start: new Date(year + 1, 5, 1), end: new Date(year + 1, 6, 31, 23, 59, 59, 999) };
    }
    return { start: now > start ? now : start, end };
  }
  if (id === 'new-this-week') {
    // Visible range = next 90 days (sort by created_at handled separately).
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 90);
    return { start, end };
  }
  return null;
}
