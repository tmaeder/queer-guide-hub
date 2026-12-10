import { useTranslation } from 'react-i18next';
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
  CRUISE_REGIONS,
  CRUISE_SAILING_TYPES,
  upcomingMonths,
  type CruiseListFilters,
} from '@/lib/cruise';

const ALL = 'all';

/**
 * Filters for /events/cruises. State lives in the URL (owned by the page).
 * Radix Select cannot hold an empty value, so "no filter" is the 'all' item.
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

  const field = <K extends keyof CruiseListFilters>(
    key: K,
    label: string,
    options: Array<[string, string]>,
  ) => (
    <Select
      value={(filters[key] as string | null) ?? ALL}
      onValueChange={(v) => onChange({ ...filters, [key]: v === ALL ? null : v })}
    >
      <SelectTrigger className="h-10 w-auto min-w-36" aria-label={label}>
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
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={t('events.cruise.filters.label', 'Filter cruises')}
    >
      {field(
        'month',
        t('events.cruise.filters.anyMonth', 'Any month'),
        upcomingMonths(now).map((m) => [m, monthFmt.format(new Date(`${m}-01T00:00:00Z`))]),
      )}
      {field(
        'region',
        t('events.cruise.filters.anyRegion', 'Any region'),
        CRUISE_REGIONS.map((r) => [r, t(`events.cruise.region.${r}`)]),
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
      <label className="inline-flex min-h-10 items-center gap-2 px-2 text-13">
        <Switch
          checked={filters.hideSoldOut}
          onCheckedChange={(v) => onChange({ ...filters, hideSoldOut: v })}
        />
        {t('events.cruise.filters.hideSoldOut', 'Hide sold out')}
      </label>
    </div>
  );
}
