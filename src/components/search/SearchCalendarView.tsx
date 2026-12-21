import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { cn } from '@/lib/utils';
import type { SearchResult } from '@/hooks/useSearch';
import { ResultCard } from './ResultCard';

export interface SearchCalendarViewProps {
  results: SearchResult[];
  query: string;
  /** Analytics only — the cards navigate themselves via a real anchor. */
  onActivate?: (result: SearchResult) => void;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Calendar view for dated search results (events): an agenda grouped by day,
 * under a sticky one-row strip of the days that have results. A month grid was
 * mostly empty cells and took a column beside the list; the strip holds only
 * the days that matter and jumps the agenda to one. Undated results fall into a
 * trailing section. Read-only over the current result set (no fetch of its own).
 */
export function SearchCalendarView({ results, query, onActivate }: SearchCalendarViewProps) {
  const { t } = useTranslation();
  const agendaRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const { byDay, dayKeys, undated } = useMemo(() => {
    const map = new Map<string, SearchResult[]>();
    const undatedList: SearchResult[] = [];
    for (const r of results) {
      if (!r.date) {
        undatedList.push(r);
        continue;
      }
      const d = new Date(r.date);
      if (Number.isNaN(d.getTime())) {
        undatedList.push(r);
        continue;
      }
      const k = dayKey(d);
      const arr = map.get(k);
      if (arr) arr.push(r);
      else map.set(k, [r]);
    }
    const keys = [...map.keys()].sort();
    return {
      byDay: map,
      dayKeys: keys,
      undated: undatedList,
    };
  }, [results]);

  const [selected, setSelected] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const today = dayKey(new Date());
  // Open the strip on the first upcoming day; past days stay reachable to the left.
  const firstUpcoming = dayKeys.find((k) => k >= today) ?? null;
  useEffect(() => {
    if (!firstUpcoming) return;
    const chip = stripRef.current?.querySelector<HTMLElement>(`[data-day="${firstUpcoming}"]`);
    if (chip && stripRef.current) stripRef.current.scrollLeft = chip.offsetLeft - 8;
  }, [firstUpcoming]);

  const jumpTo = (k: string) => {
    setSelected(k);
    dayRefs.current[k]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const fmtHeading = (k: string) =>
    new Date(`${k}T00:00:00`).toLocaleDateString(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });

  return (
    <div className="flex flex-col gap-4">
      {dayKeys.length > 0 && (
        <nav
          aria-label={t('search.calendar.jump', 'Jump to a date')}
          className={cn('sticky z-20 -mx-1 rounded-container sticky-glass', STICKY_UNDER_HEADER)}
        >
          <div
            ref={stripRef}
            className="flex items-center gap-2 overflow-x-auto px-1 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {dayKeys.map((k, i) => {
              const d = new Date(`${k}T00:00:00`);
              const newMonth = i === 0 || dayKeys[i - 1].slice(0, 7) !== k.slice(0, 7);
              const on = selected === k;
              const past = k < today;
              return (
                <Fragment key={k}>
                  {newMonth && (
                    <span className="shrink-0 ps-1 text-2xs font-bold uppercase tracking-wide text-muted-foreground">
                      {d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                    </span>
                  )}
                  <button
                    type="button"
                    data-day={k}
                    aria-pressed={on}
                    aria-label={fmtHeading(k)}
                    onClick={() => jumpTo(k)}
                    className={cn(
                      'relative flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center rounded-element px-2 leading-none',
                      on
                        ? 'bg-foreground text-background'
                        : 'bg-card shadow-soft hover:bg-foreground hover:text-background',
                      past && !on && 'text-muted-foreground',
                    )}
                  >
                    <span className="text-2xs font-bold uppercase">
                      {d.toLocaleDateString(undefined, { weekday: 'short' })}
                    </span>
                    <span className="text-15 font-bold tabular-nums">{d.getDate()}</span>
                    {byDay.get(k)!.length > 1 && (
                      <span className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-track-yellow px-1 text-3xs font-bold text-track-ring ring-1 ring-track-ring">
                        {byDay.get(k)!.length}
                      </span>
                    )}
                  </button>
                </Fragment>
              );
            })}
          </div>
        </nav>
      )}

      <div ref={agendaRef} className="flex flex-col gap-6">
        {dayKeys.length === 0 && undated.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('search.calendar.empty', 'No dated results to show.')}
          </p>
        )}

        {dayKeys.map((k) => (
          <section
            key={k}
            ref={(el) => {
              dayRefs.current[k] = el;
            }}
            aria-label={fmtHeading(k)}
          >
            <h3
              className={cn(
                'mb-2 text-13 font-semibold uppercase tracking-wider',
                selected === k ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {fmtHeading(k)}
            </h3>
            <div className="flex flex-col gap-4">
              {byDay.get(k)!.map((r) => (
                <ResultCard
                  key={`${r.type}-${r.objectID}`}
                  result={r}
                  view="list"
                  query={query}
                  onActivate={onActivate}
                />
              ))}
            </div>
          </section>
        ))}

        {undated.length > 0 && (
          <section aria-label={t('search.calendar.undated', 'Undated')}>
            <h3 className="mb-2 text-13 font-semibold uppercase tracking-wider text-muted-foreground">
              {t('search.calendar.undated', 'Undated')}
            </h3>
            <div className="flex flex-col gap-4">
              {undated.map((r) => (
                <ResultCard
                  key={`${r.type}-${r.objectID}`}
                  result={r}
                  view="list"
                  query={query}
                  onActivate={onActivate}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
