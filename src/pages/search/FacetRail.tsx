import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { DatePickerWithRange } from '@/components/ui/date-range-picker';
import { Search, X } from '@/components/icons';
import { formatNewsTag } from '@/lib/newsTags';
import { trackSearchUx } from '@/lib/searchClient';
import { useFacetSearch, type FacetQueryField } from '@/hooks/useFacetSearch';
import { useTopicClusters } from '@/hooks/useTopicClusters';
import type { FacetDistribution, FacetStats, SearchFilters } from '@/hooks/useSearch';
import type { SearchFilterKey } from '@/config/searchTypeConfig';
import { cn } from '@/lib/utils';

const VISIBLE = 6;
const SEARCHABLE_FROM = 8;
// Facet values arrive lowercased; CSS capitalize would print "Lgbtq".
const ACRONYM = /^(lgbt[a-z+]*|bdsm|hiv|poc|bipoc|qtbipoc|qtpoc|tgnc)$/i;

interface FacetRailProps {
  query: string;
  filters: SearchFilters;
  facets: FacetDistribution;
  stats: FacetStats | null;
  filterKeys: SearchFilterKey[];
  onChange: (next: SearchFilters) => void;
  onClearAll: () => void;
}

/**
 * The filter rail. Every list shows counts for the current search; long lists
 * get a "search within" box that asks Typesense for every matching value, and
 * the price slider's bounds come from the result set (facet stats) rather than
 * a fixed 0–1000.
 */
export function FacetRail({
  query,
  filters,
  facets,
  stats,
  filterKeys,
  onChange,
  onClearAll,
}: FacetRailProps) {
  const { t } = useTranslation();
  const show = (k: SearchFilterKey) => filterKeys.includes(k);
  const { clusters } = useTopicClusters();

  const toggleIn = (key: 'categories' | 'tags' | 'target_groups', value: string) => {
    const current = filters[key] ?? [];
    const on = current.some((v) => v.toLowerCase() === value.toLowerCase());
    const next = on
      ? current.filter((v) => v.toLowerCase() !== value.toLowerCase())
      : [...current, value];
    onChange({ ...filters, [key]: next.length ? next : undefined });
    if (!on) void trackSearchUx('facet_apply', { facet: key, value, query });
  };

  const hasAny =
    !!filters.location ||
    !!filters.priceRange ||
    !!filters.dateRange ||
    !!filters.free ||
    !!filters.featured ||
    !!filters.categories?.length ||
    !!filters.tags?.length ||
    !!filters.target_groups?.length ||
    !!filters.cluster_ids?.length;

  return (
    <div className="flex flex-col gap-6">
      <h2 className="sr-only">{t('search.filters', 'Filters')}</h2>
      {hasAny && (
        <Button variant="ghost" size="sm" className="self-start" onClick={onClearAll}>
          {t('search.clearAll', 'Clear all')}
        </Button>
      )}

      {show('geo') && (
        <FacetList
          title={t('search.filter.city', 'City')}
          field="city"
          query={query}
          filters={filters}
          counts={facets.city}
          selected={filters.location ? [filters.location] : []}
          onToggle={(v) =>
            onChange({ ...filters, location: filters.location === v ? undefined : v })
          }
        />
      )}

      {show('date') && <DateFacet filters={filters} onChange={onChange} />}

      {show('price') && <PriceFacet filters={filters} stats={stats} onChange={onChange} />}

      {(show('free') || show('featured')) && (
        <div data-facet-group className="flex flex-col gap-4">
          {show('free') && (
            <Toggle
              label={t('search.filter.freeOnly', 'Free only')}
              checked={!!filters.free}
              onChange={(on) => onChange({ ...filters, free: on || undefined })}
            />
          )}
          {show('featured') && (
            <Toggle
              label={t('search.filter.featuredOnly', 'Featured only')}
              checked={!!filters.featured}
              onChange={(on) => onChange({ ...filters, featured: on || undefined })}
            />
          )}
        </div>
      )}

      {show('category') && (
        <FacetList
          title={t('search.filter.category', 'Category')}
          field="category"
          query={query}
          filters={filters}
          counts={facets.category_options ?? facets.category}
          selected={filters.categories ?? []}
          format={(v) => v.replace(/_/g, ' ')}
          onToggle={(v) => toggleIn('categories', v)}
        />
      )}

      {show('targetGroups') && (
        <FacetList
          title={t('search.filter.audience', 'Audience')}
          field="target_groups"
          query={query}
          filters={filters}
          counts={facets.target_groups}
          selected={filters.target_groups ?? []}
          format={(v) => v.replace(/_/g, ' ')}
          onToggle={(v) => toggleIn('target_groups', v)}
        />
      )}

      <FacetList
        title={t('search.filter.tags', 'Tags')}
        field="tags"
        query={query}
        filters={filters}
        counts={facets.tags}
        selected={filters.tags ?? []}
        format={formatNewsTag}
        onToggle={(v) => toggleIn('tags', v)}
      />

      {show('category') && clusters.length > 0 && (
        <fieldset data-facet-group className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-bold">{t('search.filter.topics', 'Topics')}</legend>
          {clusters.map((c) => (
            <CheckRow
              key={c.id}
              label={c.name}
              checked={!!filters.cluster_ids?.includes(c.id)}
              onToggle={() => {
                const cur = filters.cluster_ids ?? [];
                const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id];
                onChange({ ...filters, cluster_ids: next.length ? next : undefined });
              }}
            />
          ))}
        </fieldset>
      )}
    </div>
  );
}

function CheckRow({
  label,
  count,
  checked,
  onToggle,
}: {
  label: string;
  count?: number;
  checked: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-8 items-center gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={onToggle}
        className="size-5 bg-card shadow-none"
      />
      <label
        htmlFor={id}
        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-sm"
      >
        <span
          className={cn(
            'truncate',
            ACRONYM.test(label) ? 'uppercase' : 'capitalize',
            checked && 'font-bold',
          )}
        >
          {label}
        </span>
        {count != null && (
          <span className="tabular-nums text-xs text-muted-foreground">
            {count.toLocaleString()}
          </span>
        )}
      </label>
    </div>
  );
}

function FacetList({
  title,
  field,
  query,
  filters,
  counts,
  selected,
  format = (v) => v,
  onToggle,
}: {
  title: string;
  field: FacetQueryField;
  query: string;
  filters: SearchFilters;
  counts?: Record<string, number>;
  selected: string[];
  format?: (v: string) => string;
  onToggle: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  // German nouns keep their capital inside a sentence.
  const what = i18n.language?.startsWith('de') ? title : title.toLowerCase();
  const [expanded, setExpanded] = useState(false);
  const [needle, setNeedle] = useState('');
  const remote = useFacetSearch(field, needle, query, filters);

  const all = Object.entries(counts ?? {})
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1]);
  if (all.length === 0 && selected.length === 0) return null;

  const selectedLower = new Set(selected.map((s) => s.toLowerCase()));
  const lowerNeedle = needle.trim().toLowerCase();
  const source: [string, number][] = remote.active
    ? remote.values
      ? Object.entries(remote.values).sort((a, b) => b[1] - a[1])
      : all.filter(([v]) => format(v).toLowerCase().includes(lowerNeedle))
    : all;
  const unselected = source.filter(([v]) => !selectedLower.has(v.toLowerCase()));
  const shown = remote.active || expanded ? unselected : unselected.slice(0, VISIBLE);
  const countOf = new Map(all.map(([v, c]) => [v.toLowerCase(), c]));

  return (
    <fieldset data-facet-group className="flex min-w-0 flex-col gap-1">
      <legend className="mb-2 text-sm font-bold">{title}</legend>
      {all.length >= SEARCHABLE_FROM && (
        <div className="relative mb-2">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={needle}
            onChange={(e) => setNeedle(e.target.value)}
            placeholder={t('search.filter.findIn', {
              defaultValue: 'Find {{what}}',
              what,
            })}
            aria-label={t('search.filter.findIn', {
              defaultValue: 'Find {{what}}',
              what,
            })}
            className="h-9 bg-card pl-8 text-sm shadow-none"
          />
        </div>
      )}
      {selected.map((v) => (
        <CheckRow
          key={`sel-${v}`}
          label={format(v)}
          count={countOf.get(v.toLowerCase())}
          checked
          onToggle={() => onToggle(v)}
        />
      ))}
      {shown.map(([v, c]) => (
        <CheckRow
          key={v}
          label={format(v)}
          count={c}
          checked={false}
          onToggle={() => onToggle(v)}
        />
      ))}
      {remote.active && !remote.loading && shown.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {t('search.filter.noMatch', 'No matching values.')}
        </p>
      )}
      {!remote.active && unselected.length > VISIBLE && (
        <button
          type="button"
          className="mt-1 self-start rounded-badge text-xs font-bold underline underline-offset-2"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded
            ? t('search.filter.showLess', 'Show less')
            : t('search.filter.showMore', {
                defaultValue: 'Show {{count}} more',
                count: unselected.length - VISIBLE,
              })}
        </button>
      )}
    </fieldset>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

const PRICE_FALLBACK = { min: 0, max: 1000 };

function PriceFacet({
  filters,
  stats,
  onChange,
}: {
  filters: SearchFilters;
  stats: FacetStats | null;
  onChange: (next: SearchFilters) => void;
}) {
  const { t, i18n } = useTranslation();
  const bounds = stats?.price && stats.price.max > stats.price.min ? stats.price : PRICE_FALLBACK;
  const min = Math.floor(bounds.min);
  const max = Math.ceil(bounds.max);
  const step = max - min > 200 ? 10 : 1;
  const value = filters.priceRange ?? [min, max];
  // Local while dragging; the search runs on release so a drag is one request.
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const shown = draft ?? value;
  const money = (n: number) =>
    new Intl.NumberFormat(i18n.language, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    }).format(n);
  return (
    <fieldset data-facet-group className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 flex w-full items-center justify-between text-sm font-bold">
        {t('search.filter.price', 'Price')}
        {filters.priceRange && (
          <button
            type="button"
            className="rounded-badge p-1 text-muted-foreground hover:text-foreground"
            aria-label={t('search.filter.clearPrice', 'Clear price')}
            onClick={() => onChange({ ...filters, priceRange: undefined })}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </legend>
      <Slider
        min={min}
        max={max}
        step={step}
        value={shown}
        onValueChange={(r) => setDraft([r[0], r[1]])}
        onValueCommit={(r) => {
          setDraft(null);
          onChange({
            ...filters,
            priceRange: r[0] <= min && r[1] >= max ? undefined : [r[0], r[1]],
          });
        }}
        aria-label={t('search.filter.price', 'Price')}
      />
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>{money(shown[0])}</span>
        <span>{money(shown[1])}</span>
      </div>
    </fieldset>
  );
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function datePresets(now = new Date()): { id: string; range: [Date, Date] }[] {
  const today = startOfDay(now);
  const day = today.getDay();
  const sat = new Date(today);
  sat.setDate(today.getDate() + ((6 - day + 7) % 7));
  const fri = new Date(sat);
  fri.setDate(sat.getDate() - 1);
  const sun = new Date(sat);
  sun.setDate(sat.getDate() + 1);
  const week = new Date(today);
  week.setDate(today.getDate() + 6);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  return [
    { id: 'today', range: [today, endOfDay(today)] },
    {
      id: 'weekend',
      range: [day === 0 ? today : day === 6 ? today : fri, endOfDay(day === 0 ? today : sun)],
    },
    { id: 'week', range: [today, endOfDay(week)] },
    { id: 'month', range: [today, endOfDay(monthEnd)] },
  ];
}

function DateFacet({
  filters,
  onChange,
}: {
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
}) {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    today: t('search.date.today', 'Today'),
    weekend: t('search.date.weekend', 'This weekend'),
    week: t('search.date.week', 'Next 7 days'),
    month: t('search.date.month', 'This month'),
  };
  const current = filters.dateRange;
  const same = (a: [Date, Date]) =>
    !!current &&
    a[0].toDateString() === current[0].toDateString() &&
    a[1].toDateString() === current[1].toDateString();
  return (
    <fieldset data-facet-group className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-bold">{t('search.filter.dates', 'Dates')}</legend>
      <div className="flex flex-wrap gap-1">
        {datePresets().map((p) => {
          const on = same(p.range);
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ ...filters, dateRange: on ? undefined : p.range })}
              className={cn(
                'min-h-8 rounded-badge px-2 text-xs font-bold',
                on
                  ? 'bg-foreground text-background'
                  : 'bg-muted hover:bg-foreground hover:text-background',
              )}
            >
              {labels[p.id]}
            </button>
          );
        })}
      </div>
      <DatePickerWithRange
        date={current ? { from: current[0], to: current[1] } : undefined}
        onSelect={(r) =>
          onChange({ ...filters, dateRange: r?.from && r.to ? [r.from, r.to] : undefined })
        }
      />
    </fieldset>
  );
}
