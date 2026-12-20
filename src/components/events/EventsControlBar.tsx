import { useTranslation } from 'react-i18next';
import { Search, Filter, History } from '@/components/icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { FilterChip } from '@/components/transit/FilterChip';
import { COUNTED_PRESETS, PresetChips, type EventPresetId } from '@/components/events/PresetChips';

interface EventsControlBarProps {
  search: string;
  onSearchChange: (v: string) => void;
  onSearchSubmit: () => void;

  activePreset: EventPresetId | null;
  onPresetSelect: (p: EventPresetId | null) => void;
  presetCounts?: Partial<Record<EventPresetId, number>>;

  showPast: boolean;
  onToggleShowPast: () => void;

  /** How many of the sheet's own dimensions are set — the badge on Filters. */
  sheetFilterCount: number;
  onOpenFilters: () => void;
  filtersOpen: boolean;
}

/** Compact search and preset navigation; secondary filters open in a sheet. */
export function EventsControlBar({
  search,
  onSearchChange,
  onSearchSubmit,
  activePreset,
  onPresetSelect,
  presetCounts,
  showPast,
  onToggleShowPast,
  sheetFilterCount,
  onOpenFilters,
  filtersOpen,
}: EventsControlBarProps) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t('pages.events.filtersAriaLabel', 'Filter events')}
      className="grid gap-2 rounded-container border border-border-hairline bg-card p-2 lg:grid-cols-[minmax(18rem,1fr)_minmax(0,2fr)]"
    >
      {/* Row 1 — search, and one door to everything else. */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={t('pages.events.searchLabel', 'Search events')}
            placeholder={t('pages.events.searchPlaceholder', 'Search events, cities, organizers')}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearchSubmit()}
            className="h-11 border-transparent bg-transparent text-foreground placeholder:text-muted-foreground pl-10 shadow-none focus:bg-background"
          />
        </div>
        <Button
          variant="ghost"
          className="shrink-0"
          onClick={onOpenFilters}
          aria-expanded={filtersOpen}
        >
          <Filter size={16} />
          <span className="sr-only sm:not-sr-only">{t('pages.events.filters', 'Filters')}</span>
          {sheetFilterCount > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center bg-foreground px-1.5 text-2xs font-bold text-background">
              {sheetFilterCount}
            </span>
          )}
        </Button>
      </div>

      {/* Row 2 — presets. The past-events toggle rides the same scrollable line
          rather than claiming one of its own: it is a time window like every
          chip beside it, and it stays VISIBLE rather than being demoted into the
          sheet, because "you are looking at events that already happened" is
          state a reader must be able to see without opening anything. */}
      <PresetChips
        compact
        active={activePreset}
        onSelect={onPresetSelect}
        counts={presetCounts}
        reserveCountFor={COUNTED_PRESETS}
        trailing={
          <FilterChip
            active={showPast}
            onClick={onToggleShowPast}
            className="ms-2"
            label={
              <>
                <History className="h-3.5 w-3.5" aria-hidden />
                {t('pages.events.showPastEvents', 'Show past events')}
              </>
            }
          />
        }
      />
    </div>
  );
}
