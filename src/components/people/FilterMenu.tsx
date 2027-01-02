import { useTranslation } from 'react-i18next';
import { forwardRef, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from 'react';
import { ChevronDown, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { humanizeFilterValue } from '@/lib/humanizeFilterValue';

/**
 * The People page's filter toolbar: one row of menu buttons whose options
 * open in a popover, plus a chip row that appears only while a filter is on.
 * Shared by the Everyone (member directory) and Dating views so both read the
 * same way (docs/plans/2026-12-11-meet-people-dating-merge-design.md). Each
 * view keeps its own filter vocabulary and its own query.
 */

export type FilterIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;

/**
 * The row of menu buttons. One scrolling line on phones, wraps when there is
 * room. `leading` (the Dating toggle) goes first, set off by a rule, because
 * it changes which list the other filters act on.
 */
export function FilterMenuRow({
  leading,
  children,
}: {
  leading?: ReactNode;
  children?: ReactNode;
}) {
  // The py/-my pair keeps focus rings from being clipped by the scroll container.
  return (
    <div className="no-scrollbar -my-1 flex items-center gap-2 overflow-x-auto py-1 sm:flex-wrap sm:overflow-visible">
      {leading && (
        <>
          {leading}
          {children && <span aria-hidden className="h-6 w-px shrink-0 bg-foreground/20" />}
        </>
      )}
      {children}
    </div>
  );
}

/** One filter as a button with its options in a popover, so the results start high. */
export function FilterPopover({
  label,
  icon,
  count,
  summary,
  wide = false,
  children,
}: {
  label: string;
  icon: FilterIcon;
  count: number;
  summary?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <FilterTrigger label={label} icon={icon} count={count} summary={summary} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          'p-4',
          wide ? 'w-[min(32rem,calc(100vw-2rem))]' : 'w-[min(22rem,calc(100vw-2rem))]',
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

interface FilterTriggerProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  /** Decorative; the label stays the accessible name. */
  icon?: FilterIcon;
  count: number;
  summary?: string;
  /** False for a toggle that opens no menu. */
  chevron?: boolean;
}

export const FilterTrigger = forwardRef<HTMLButtonElement, FilterTriggerProps>(
  function FilterTrigger(
    { label, icon: Icon, count, summary, chevron = true, className, ...props },
    ref,
  ) {
    return (
      <Button
        ref={ref}
        variant="ghost"
        size="sm"
        // 44px tall (the Button's own target-size floor); shrink-0 so a
        // trigger keeps its width inside the scrolling phone row.
        className={cn(
          'shrink-0 gap-1.5 bg-surface-container px-4 text-13 font-semibold hover:bg-surface-container-high [&[data-state=open]>svg:last-child]:rotate-180',
          count > 0 && 'bg-foreground text-background hover:bg-foreground/90 hover:text-background',
          className,
        )}
        {...props}
      >
        {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
        <span>{summary ?? label}</span>
        {count > 0 && !summary && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-background px-1 text-2xs font-bold tabular-nums text-foreground">
            {count}
          </span>
        )}
        {chevron && (
          <ChevronDown className="h-3.5 w-3.5 transition-transform duration-fast" aria-hidden />
        )}
      </Button>
    );
  },
);

const optionClass =
  'min-h-8 shrink-0 rounded-element bg-surface-container px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Pressable options. `single` allows at most one value (pressing it again clears it). */
export function InlineMultiSelect({
  label,
  values,
  selected,
  onChange,
  single = false,
  format = humanizeFilterValue,
  icons,
}: {
  label: string;
  values: readonly string[];
  selected: string[];
  onChange: (values: string[]) => void;
  single?: boolean;
  format?: (value: string) => string;
  /** Optional icon per value, shown before its label. */
  icons?: Partial<
    Record<string, ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>>
  >;
}) {
  const toggleValue = (value: string) => {
    const on = selected.includes(value);
    if (single) onChange(on ? [] : [value]);
    else onChange(on ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {values.map((value) => {
          const checked = selected.includes(value);
          const Icon = icons?.[value];
          return (
            <button
              key={value}
              type="button"
              onClick={() => toggleValue(value)}
              className={cn(
                optionClass,
                Icon && 'inline-flex items-center gap-1.5',
                checked && 'bg-foreground text-background hover:bg-foreground/90',
              )}
              aria-pressed={checked}
            >
              {Icon && <Icon size={14} aria-hidden />}
              {format(value)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface FilterChip {
  key: string;
  label: string;
  remove: () => void;
}

/** Active filters as removable chips, with Clear all. Renders nothing when empty. */
export function ActiveFilterChips({
  chips,
  onClearAll,
}: {
  chips: FilterChip[];
  onClearAll: () => void;
}) {
  const { t } = useTranslation();
  if (!chips.length) return null;
  return (
    <div
      className="no-scrollbar -my-1 flex items-center gap-1.5 overflow-x-auto py-1"
      aria-label={t('filterMenu.active', 'Active filters')}
    >
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.remove}
          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-element bg-surface-container px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('filterMenu.remove', 'Remove {{name}} filter', { name: chip.label })}
        >
          {chip.label}
          <X className="h-3 w-3" aria-hidden />
        </button>
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="min-h-8 shrink-0 px-2 text-xs font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('common.clearAll', 'Clear all')}
      </button>
    </div>
  );
}
