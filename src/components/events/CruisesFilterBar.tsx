import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, SlidersHorizontal, ChevronDown } from '@/components/icons';
import { Input } from '@/components/ui/input';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { useDebounce } from '@/hooks/useDebounce';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  CRUISE_CROWDS,
  CRUISE_LENGTHS,
  CRUISE_QUERY_MAX,
  CRUISE_REGIONS,
  CRUISE_SAILING_TYPES,
  pastMonths,
  upcomingMonths,
  type CruiseListFilters,
  type CruiseWhen,
} from '@/lib/cruise';

const ALL = 'all';

/**
 * Filters for /events/cruises. State lives in the URL (owned by the page).
 * Radix Select cannot hold an empty value, so "no filter" is the 'all' item.
 * Upcoming and Past switch the list; switching clears the month, because
 * the month lists of the two modes do not overlap.
 */
export function CruisesFilterBar({
  filters,
  onChange,
  now = new Date(),
}: {
  filters: CruiseListFilters;
  onChange: (next: CruiseListFilters) => void;
  now?: Date;
}) {
  const { t, i18n } = useTranslation();
  const monthFmt = new Intl.DateTimeFormat(i18n.language || 'en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const past = filters.when === 'past';

  // The search box keeps its own text and writes to the URL after a pause.
  // When the URL changes from outside (Clear filters), the box follows it.
  const [text, setText] = useState(filters.q ?? '');
  const [lastQ, setLastQ] = useState(filters.q);
  if (filters.q !== lastQ) {
    setLastQ(filters.q);
    setText(filters.q ?? '');
  }
  const debounced = useDebounce(text, 300);
  useEffect(() => {
    if (text !== debounced) return;
    const next = debounced.trim() || null;
    if (next !== filters.q) onChange({ ...filters, q: next });
  }, [debounced, text, filters, onChange]);

  const setWhen = (when: CruiseWhen) => {
    if (when === filters.when) return;
    onChange({ ...filters, when, month: null, hideSoldOut: false });
  };

  const field = <K extends keyof CruiseListFilters>(
    key: K,
    label: string,
    options: Array<[string, string]>,
  ) => (
    <Select
      value={(filters[key] as string | null) ?? ALL}
      onValueChange={(v) => onChange({ ...filters, [key]: v === ALL ? null : v })}
    >
      <SelectTrigger
        className="h-11 w-full min-w-0 border-border-hairline bg-background shadow-none"
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}</SelectItem>
        {options.map(([value, text]) => (
          <SelectItem key={value} value={value}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div
      className="grid grid-cols-2 items-center gap-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(9rem,auto)_auto]"
      role="group"
      aria-label={t('events.cruise.filters.label', 'Filter cruises')}
    >
      <div className="relative col-span-2 lg:col-span-1">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={text}
          maxLength={CRUISE_QUERY_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('events.cruise.filters.searchPlaceholder', 'Ship, operator or port')}
          aria-label={t('events.cruise.filters.search', 'Search cruises')}
          className="h-11 w-full border-transparent bg-transparent text-foreground placeholder:text-muted-foreground pl-8 shadow-none focus:bg-background"
        />
      </div>
      <div
        className="flex gap-1"
        role="group"
        aria-label={t('events.cruise.filters.when', 'Which sailings')}
      >
        <ToggleChip pressed={!past} onPressedChange={() => setWhen('upcoming')}>
          {t('events.cruise.filters.upcoming', 'Upcoming')}
        </ToggleChip>
        <ToggleChip pressed={past} onPressedChange={() => setWhen('past')}>
          {t('events.cruise.filters.past', 'Past')}
        </ToggleChip>
      </div>
      {field(
        'region',
        t('events.cruise.filters.anyRegion', 'Any region'),
        CRUISE_REGIONS.map((r) => [r, t(`events.cruise.region.${r}`)]),
      )}
      <details
        className="group/cruise col-span-2 lg:contents"
        open={
          Boolean(
            filters.month || filters.type || filters.crowd || filters.length || filters.hideSoldOut,
          ) || undefined
        }
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-element px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          {t('pages.events.filters', 'Filters')}
          <ChevronDown
            className="h-4 w-4 transition-transform group-open/cruise:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="col-span-full grid gap-4 border-t border-border-hairline p-4 sm:grid-cols-2 lg:grid-cols-3">
          {field(
            'month',
            t('events.cruise.filters.anyMonth', 'Any month'),
            (past ? pastMonths(now) : upcomingMonths(now)).map((m) => [
              m,
              monthFmt.format(new Date(`${m}-01T00:00:00Z`)),
            ]),
          )}
          {field(
            'type',
            t('events.cruise.filters.anyType', 'Any type'),
            CRUISE_SAILING_TYPES.map((s) => [s, t(`events.cruise.sailingType.${s}`)]),
          )}
          {field(
            'crowd',
            t('events.cruise.filters.anyCrowd', 'Any crowd'),
            CRUISE_CROWDS.map((c) => [c, t(`events.cruise.crowd.${c}`)]),
          )}
          {field(
            'length',
            t('events.cruise.filters.anyLength', 'Any length'),
            CRUISE_LENGTHS.map((l) => [l, t(`events.cruise.length.${l}`)]),
          )}
          {!past && (
            <label className="inline-flex min-h-10 items-center gap-2 px-2 text-13">
              <Switch
                checked={filters.hideSoldOut}
                onCheckedChange={(v) => onChange({ ...filters, hideSoldOut: v })}
              />
              {t('events.cruise.filters.hideSoldOut', 'Hide sold out')}
            </label>
          )}
        </div>
      </details>
    </div>
  );
}
