import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { formatEventMergeBound, formatUnattributedMergeDate } from '@/lib/eventMergeDatePreview';
import type { EventDateBounds } from '@/lib/eventDatePrecision';
import { MergeFieldChoices } from '@/components/admin/triage/MergeFieldChoices';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PreviewRecord {
  id: string;
  title: string;
  slug: string | null;
  start_date: string | null;
  end_date?: string | null;
  field_provenance?: unknown;
  timezone: string | null;
  city: string | null;
  venue_name: string | null;
  series: boolean;
  values: Record<string, unknown>;
  sources: { id: string; source: string; url: string | null }[];
  redirects: string[];
  moves: Record<string, number>;
  stays: Record<string, number>;
}

interface Issue {
  code: string;
  event_id: string;
}

export interface EventMergePreview {
  keep_id: string;
  revision: string;
  records: PreviewRecord[];
  automatic: Record<string, unknown>;
  references?: Record<string, string>;
  blockers: Issue[];
  warnings: Issue[];
}

const ISSUE_TEXT: Record<string, string> = {
  programme: 'is part of the same programme. A programme and its part are not duplicates.',
  visibility:
    'has a different visibility. Private details could become public. Align the visibility first.',
  country: 'is in another country.',
  start: 'starts at another time. After the merge this date disappears from the site.',
  city: 'is in another city.',
  venue: 'is at another venue.',
  venue_added:
    'has a linked venue, the event that stays has none. The venue is taken over with its city, unless you choose the empty value under “Linked venue”.',
  decided_distinct: 'was already reviewed and kept as a separate event.',
};

const MOVE_TEXT: Record<string, string> = {
  attendees: 'attendees',
  trip_places: 'trip entries',
  guide_picks: 'guide picks',
  programme_children: 'programme items',
};

function bounds(record: PreviewRecord): EventDateBounds {
  return {
    start_date: record.start_date,
    end_date:
      record.end_date ??
      (typeof record.values.end_date === 'string' ? record.values.end_date : null),
    timezone: record.timezone,
    field_provenance: record.field_provenance,
  };
}
function when(record: PreviewRecord): string {
  return formatEventMergeBound(bounds(record), 'start_date');
}

interface Props {
  eventIds: string[];
  onClose: () => void;
  /** Called after a merge and after an undo, so the list reloads. */
  onChanged: () => void;
}

export function MergeEventsDialog({ eventIds, onClose, onChanged }: Props) {
  const [keepId, setKeepId] = useState(eventIds[0]);
  const [edits, setEdits] = useState<{ revision: string; choices: Record<string, string> }>();
  // Tied to the revision: a confirmation never carries over to changed data.
  const [confirmed, setConfirmed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dropIds = eventIds.filter((id) => id !== keepId);

  const preview = useQuery({
    queryKey: ['event-merge-preview', keepId, dropIds],
    queryFn: async () => {
      const { data, error: failure } = await untypedRpc('admin_event_merge_preview', {
        p_keep_id: keepId,
        p_drop_ids: dropIds,
      });
      if (failure) throw failure;
      return data as EventMergePreview;
    },
    staleTime: 0,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const data = preview.data;
  // The revision covers the records only, so the choice of survivor is part of the key.
  const stamp = data && `${data.keep_id}:${data.revision}`;
  const choices = edits && edits.revision === stamp ? edits.choices : {};
  const titleOf = (id: string) => data?.records.find((r) => r.id === id)?.title ?? 'This event';
  const needsConfirm = !!data && data.warnings.length > 0;
  const ready =
    !!data &&
    !preview.isFetching &&
    data.blockers.length === 0 &&
    (!needsConfirm || confirmed === stamp);

  async function undo(auditIds: string[]) {
    const { error: failure } = await untypedRpc('admin_undo_event_merges', {
      p_audit_ids: auditIds,
    });
    if (failure) toast.error(`Could not undo the merge: ${failure.message}`);
    else {
      toast.success('Merge undone.');
      onChanged();
    }
  }

  async function merge() {
    if (!data || !ready) return;
    setBusy(true);
    setError(undefined);
    const { data: result, error: failure } = await untypedRpc('admin_merge_events', {
      p_keep_id: data.keep_id,
      p_drop_ids: dropIds,
      p_revision: data.revision,
      p_choices: choices,
      p_confirmed: [...new Set(data.warnings.map((warning) => warning.code))],
    });
    setBusy(false);
    if (failure) {
      setError(
        /changed|no longer available/.test(failure.message)
          ? 'An event changed in the meantime. The preview was reloaded. Check it again.'
          : failure.message,
      );
      void preview.refetch();
      return;
    }
    const auditIds = (result as { audit_ids: string[] }).audit_ids;
    toast.success(`${auditIds.length + 1} events merged into “${titleOf(data.keep_id)}”.`, {
      duration: 20000,
      action: { label: 'Undo', onClick: () => void undo(auditIds) },
    });
    onChanged();
    onClose();
  }

  const [keep, ...drops] = data?.records ?? [];
  const redirects = drops.flatMap((record) =>
    [record.slug, ...record.redirects].filter((slug): slug is string => !!slug),
  );
  const moved = Object.entries(MOVE_TEXT)
    .map(([key, label]) => [drops.reduce((sum, r) => sum + (r.moves[key] ?? 0), 0), label] as const)
    .filter(([count]) => count > 0);
  const favorites = drops.reduce((sum, r) => sum + (r.stays.favorites ?? 0), 0);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Merge {eventIds.length} events</DialogTitle>
          <DialogDescription>
            One event stays. The others disappear from the site and lead to it. You can undo this.
          </DialogDescription>
        </DialogHeader>

        {preview.isPending && (
          <p role="status" className="py-4 text-sm text-muted-foreground">
            Loading preview…
          </p>
        )}
        {preview.isError && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Could not load the preview.{' '}
                {(preview.error as { message?: string } | null)?.message}
              </span>
              <Button size="sm" variant="outline" onClick={() => void preview.refetch()}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {data && keep && (
          <div className="space-y-6" aria-busy={preview.isFetching}>
            <fieldset disabled={busy || preview.isFetching}>
              <legend className="mb-2 font-semibold">Which event stays?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {eventIds.map((id) => {
                  const record = data.records.find((r) => r.id === id)!;
                  return (
                    <label
                      key={id}
                      className="flex min-w-0 cursor-pointer items-start gap-2 rounded-element bg-muted/40 p-4 text-sm has-[:checked]:ring-2 has-[:checked]:ring-foreground"
                    >
                      <input
                        type="radio"
                        name="merge-keep"
                        value={id}
                        checked={keepId === id}
                        onChange={() => {
                          setError(undefined);
                          setKeepId(id);
                        }}
                        className="mt-1 shrink-0 accent-foreground"
                      />
                      <span className="min-w-0 break-words font-semibold">
                        {record.title}
                        <span className="block font-normal text-muted-foreground">
                          {[when(record), record.venue_name, record.city]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {record.sources.length} source{record.sources.length === 1 ? '' : 's'}
                          {record.series && ' · part of a series'}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {data.blockers.length > 0 && (
              <Alert variant="destructive">
                <AlertDescription>
                  <p className="font-semibold">These events cannot be merged.</p>
                  <ul className="mt-2 list-disc pl-4">
                    {data.blockers.map((issue) => (
                      <li key={`${issue.code}-${issue.event_id}`}>
                        “{titleOf(issue.event_id)}” {ISSUE_TEXT[issue.code] ?? issue.code}
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            {data.blockers.length === 0 && needsConfirm && (
              <Alert>
                <AlertDescription>
                  <p className="font-semibold">Check before merging</p>
                  <ul className="mt-2 list-disc pl-4">
                    {data.warnings.map((issue) => (
                      <li key={`${issue.code}-${issue.event_id}`}>
                        “{titleOf(issue.event_id)}” {ISSUE_TEXT[issue.code] ?? issue.code}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-start gap-2">
                    <Checkbox
                      id="merge-events-confirm"
                      checked={confirmed === stamp}
                      disabled={busy || preview.isFetching}
                      onCheckedChange={(checked) => setConfirmed(checked ? stamp : undefined)}
                    />
                    <label htmlFor="merge-events-confirm">
                      I checked this. It is the same event.
                    </label>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {data.blockers.length === 0 && (
              <>
                <section aria-labelledby="merge-effects">
                  <h3 id="merge-effects" className="mb-2 font-semibold">
                    What moves to “{keep.title}”
                  </h3>
                  <dl className="space-y-4 text-sm">
                    <div>
                      <dt className="font-semibold">Sources</dt>
                      <dd className="mt-1">
                        <ul className="space-y-1">
                          {drops
                            .flatMap((record) => record.sources)
                            .map((source) => (
                              <li key={source.id} className="break-all">
                                {source.source}
                                {source.url && (
                                  <>
                                    {' · '}
                                    <a href={source.url} target="_blank" rel="noreferrer">
                                      {source.url}
                                    </a>
                                  </>
                                )}
                              </li>
                            ))}
                        </ul>
                        {drops.every((record) => record.sources.length === 0) && 'No sources.'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold">Redirects</dt>
                      <dd className="mt-1">
                        <ul className="space-y-1">
                          {redirects.map((slug) => (
                            <li key={slug} className="break-all">
                              /events/{slug} → /events/{keep.slug}
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                    {moved.length > 0 && (
                      <div>
                        <dt className="font-semibold">Also</dt>
                        <dd className="mt-1">
                          {moved.map(([count, label]) => `${count} ${label}`).join(', ')}
                        </dd>
                      </div>
                    )}
                    {favorites > 0 && (
                      <div>
                        <dt className="font-semibold">Does not move</dt>
                        <dd className="mt-1">
                          {favorites} saved by members. They keep the old event in their list.
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>

                <MergeFieldChoices
                  name="events"
                  records={data.records.map((record, index) => ({
                    id: record.id,
                    label: index === 0 ? 'Stays' : `Merged: ${record.title}`,
                    values: record.values,
                  }))}
                  automatic={data.automatic}
                  references={data.references}
                  formatValue={(value, field, record) => {
                    if (field !== 'start_date' && field !== 'end_date') return undefined;
                    const source = data.records.find((entry) => entry.id === record?.id);
                    if (!source) return formatUnattributedMergeDate(value);
                    return formatEventMergeBound(
                      {
                        ...bounds(source),
                        [field]: typeof value === 'string' ? value : null,
                      },
                      field,
                    );
                  }}
                  choices={choices}
                  onChange={(next) => stamp && setEdits({ revision: stamp, choices: next })}
                  disabled={busy || preview.isFetching}
                />
              </>
            )}
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void merge()} disabled={!ready || busy}>
            {busy ? 'Merging…' : `Merge ${eventIds.length} events`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
