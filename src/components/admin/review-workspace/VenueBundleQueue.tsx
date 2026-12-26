import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { AdminTableSkeleton } from '@/components/admin/primitives/AdminLoading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  useVenueBundleActions,
  useVenueBundles,
  type VenueBundle,
  type VenueBundleCandidate,
  type VenueBundleMember,
  type VenueBundleResult,
} from '@/hooks/useVenueBundles';
import type { NoVenueReason } from '@/hooks/useReviewOutcome';
import { cn } from '@/lib/utils';
import { VenueBundleDetail } from './VenueBundleDetail';

const bundleKey = (bundle: VenueBundle) => `${bundle.city_id}:${bundle.name_key}`;
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** One decision per place: every upcoming event that names the same venue in the same city. */
export function VenueBundleQueue() {
  const mobile = useIsMobile();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<VenueBundle | null>(null);
  /** `venue` is null when the events were saved without a venue. */
  const [last, setLast] = useState<(VenueBundleResult & { venue: string | null }) | null>(null);
  const query = useVenueBundles(useDebounce(search, 300), source, page);
  const { link, undo, noVenue, handled } = useVenueBundleActions();
  const busy = link.isPending || undo.isPending || noVenue.isPending;
  const items = query.data?.items ?? [];
  const active = chosen ?? (mobile ? null : (items[0] ?? null));
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 25));

  function save(venue: VenueBundleCandidate, members: VenueBundleMember[]) {
    if (!active) return;
    link.mutate(
      { bundle: active, venueId: venue.id, members },
      {
        onSuccess: (result) => {
          setLast({ ...result, venue: venue.name });
          if (!result.failed.length && !result.interrupted) {
            toast.success(`${count(result.linked, 'event', 'events')} linked to ${venue.name}`);
            setChosen(null);
          }
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }
  function saveWithoutVenue(kind: NoVenueReason, members: VenueBundleMember[]) {
    noVenue.mutate(
      { kind, members },
      {
        onSuccess: ({ saved, ...result }) => {
          setLast({ ...result, linked: saved, venue: null });
          if (!result.failed.length && !result.interrupted) {
            toast.success(`${count(saved, 'event', 'events')} saved without a venue`);
            setChosen(null);
          }
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }
  function revert() {
    if (!last) return;
    undo.mutate(
      { batchId: last.batchId, linked: last.venue !== null },
      {
        onSuccess: (result) => {
          setLast(null);
          const text = `${count(result.undone, 'decision', 'decisions')} undone`;
          if (result.skipped.length)
            toast.warning(`${text}. ${result.skipped.length} kept: ${result.skipped[0].error}`);
          else toast.success(text);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }

  if (query.isError && !query.data)
    return (
      <div role="alert" className="space-y-4 p-6">
        <p className="text-sm">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  if (query.isLoading)
    return (
      <div className="p-4 md:p-6">
        <AdminTableSkeleton />
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {last && (
        <div
          role={last.failed.length || last.interrupted ? 'alert' : 'status'}
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-sm md:px-6"
        >
          <div className="min-w-0">
            <p>
              {count(last.linked, 'event', 'events')}{' '}
              {last.venue === null ? 'saved without a venue' : `linked to ${last.venue}`}
              {last.failed.length > 0 && `, ${last.failed.length} not saved`}.
              {last.interrupted && ` Stopped early: ${last.interrupted}`}
            </p>
            {last.failed.length > 0 && (
              <ul className="text-xs text-muted-foreground">
                {[...new Set(last.failed.map((failure) => failure.error))].map((error) => (
                  <li key={error}>
                    {last.failed.filter((failure) => failure.error === error).length}× {error}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {last.linked > 0 && (
            <Button variant="outline" size="sm" disabled={busy} onClick={revert}>
              {undo.isPending ? 'Undoing…' : `Undo ${count(last.linked, 'decision', 'decisions')}`}
            </Button>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 md:gap-4 md:pb-4 md:pr-4">
        {(!mobile || !active) && (
          <section
            aria-label="Places waiting for a venue"
            className="flex min-h-0 w-full flex-col md:w-1/3 md:min-w-72 md:max-w-96"
          >
            <div className="shrink-0 space-y-2 border-b border-border px-4 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {count(query.data?.events_total ?? 0, 'event', 'events')} in{' '}
                  {count(query.data?.total ?? 0, 'place', 'places')}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  Refresh
                </Button>
              </div>
              <Input
                aria-label="Search places"
                placeholder="Venue, city or address"
                value={search}
                disabled={busy}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                  setChosen(null);
                }}
              />
              <select
                aria-label="Import source"
                value={source ?? ''}
                disabled={busy}
                className="h-10 w-full rounded-element border border-input bg-card px-4 text-sm"
                onChange={(event) => {
                  setSource(event.target.value || null);
                  setPage(1);
                  setChosen(null);
                }}
              >
                <option value="">All import sources</option>
                {query.data?.sources.map((row) => (
                  <option key={row.source} value={row.source}>
                    {row.source} ({row.events.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
            <ul className="flex-1 md:min-h-0 md:overflow-y-auto">
              {items.length === 0 && (
                <li className="p-6 text-sm text-muted-foreground">No places waiting.</li>
              )}
              {items.map((bundle) => {
                const current = !!active && bundleKey(active) === bundleKey(bundle);
                return (
                  <li key={bundleKey(bundle)}>
                    <button
                      type="button"
                      disabled={busy}
                      aria-current={current ? 'true' : undefined}
                      onClick={() => setChosen(bundle)}
                      className={cn(
                        'block w-full border-b border-border px-4 py-2 text-left',
                        current ? 'bg-foreground text-background' : 'hover:bg-muted/60',
                      )}
                    >
                      <span className="flex justify-between gap-2 text-sm font-medium">
                        <span className="truncate">{bundle.venue_name}</span>
                        <span className="shrink-0 tabular-nums">{bundle.events}</span>
                      </span>
                      <span
                        className={cn(
                          'block truncate text-xs',
                          current ? 'text-background/80' : 'text-muted-foreground',
                        )}
                      >
                        {[bundle.city, count(bundle.series, 'series', 'series')]
                          .filter(Boolean)
                          .join(' · ')}{' '}
                        ·{' '}
                        {bundle.exact_matches === 0
                          ? 'no exact name in catalogue'
                          : bundle.exact_matches === 1
                            ? 'name in catalogue'
                            : `${bundle.exact_matches} venues with this name`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <nav
              aria-label="Place pages"
              className="flex min-h-12 shrink-0 items-center justify-between border-t border-border px-4 text-sm"
            >
              <Button
                variant="ghost"
                size="sm"
                aria-label="Previous page"
                disabled={busy || page <= 1}
                onClick={() => {
                  setPage(page - 1);
                  setChosen(null);
                }}
              >
                <ChevronLeft size={16} />
              </Button>
              <span className="tabular-nums">
                page {Math.min(page, pages)} of {pages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Next page"
                disabled={busy || page >= pages}
                onClick={() => {
                  setPage(page + 1);
                  setChosen(null);
                }}
              >
                <ChevronRight size={16} />
              </Button>
            </nav>
          </section>
        )}
        {active && (
          <div className="min-h-0 min-w-0 flex-1 bg-card md:overflow-hidden md:rounded-container md:shadow-soft">
            <VenueBundleDetail
              key={bundleKey(active)}
              bundle={active}
              busy={busy}
              handled={handled}
              onLink={save}
              onNoVenue={saveWithoutVenue}
              onBack={mobile ? () => setChosen(null) : undefined}
            />
          </div>
        )}
      </div>
    </div>
  );
}
