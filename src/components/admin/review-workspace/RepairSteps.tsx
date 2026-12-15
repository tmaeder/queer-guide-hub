import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import { StructuredFieldEditor } from '@/components/admin/triage/StructuredDataView';
import {
  reviewInlineFields,
  useReviewContext,
  useSaveReviewFields,
} from '@/hooks/useReviewContext';
import type { ReviewItem } from '@/hooks/useAdminReview';
import type { RepairGuidance } from './repairGuidance';
import { reviewCitations, reviewHttpUrl } from './reviewEvidence';
import { reviewDescriptionProblem } from './repairGuidance';

function eventStart(record: Record<string, unknown>) {
  if (typeof record.start_date !== 'string' || !Number.isFinite(Date.parse(record.start_date)))
    return 'Not recorded';
  const date = new Date(record.start_date);
  try {
    return date.toLocaleString(undefined, {
      timeZone: typeof record.timezone === 'string' ? record.timezone : 'UTC',
      timeZoneName: 'short',
    });
  } catch {
    return date.toLocaleString(undefined, { timeZone: 'UTC', timeZoneName: 'short' });
  }
}

export function RepairSteps({
  item,
  guidance,
  onEditingChange,
}: {
  item: ReviewItem;
  guidance: RepairGuidance;
  onEditingChange?: (editing: boolean) => void;
}) {
  const { openEditor } = useAdminShell();
  const context = useReviewContext(item);
  const record = context.data?.record;
  const [dirtyCount, setDirtyCount] = useState(0);
  const [editSource, setEditSource] = useState<Record<string, unknown>>();
  const expectedRecord = dirtyCount > 0 ? editSource : record;
  const expectedVersion =
    typeof expectedRecord?.updated_at === 'string' ? expectedRecord.updated_at : undefined;
  const save = useSaveReviewFields(
    item.entity_table,
    item.entity_id,
    expectedVersion,
    expectedRecord ?? undefined,
  );
  const [saved, setSaved] = useState(false);
  const fieldsKey = guidance.fields
    .map((flag) => flag.field)
    .filter((field) => reviewInlineFields(item.entity_table).includes(field))
    .join(',');
  const editable = useMemo(
    () =>
      Object.fromEntries(
        fieldsKey
          .split(',')
          .filter(Boolean)
          .map((field) => [field, record?.[field] ?? (field === 'tags' ? [] : '')]),
      ),
    [fieldsKey, record],
  );
  const sources = reviewCitations(item.meta ?? {}, record);
  const descriptionIssue = guidance.fields.some((flag) => flag.field === 'description');
  const liveness = item.meta.issue_code === 'LIVENESS_STALE';
  const handleDirtyChange = useCallback(
    (count: number) => {
      if (!dirtyCount && count) {
        setEditSource(record ?? undefined);
        setSaved(false);
      }
      setDirtyCount(count);
    },
    [dirtyCount, record],
  );
  useEffect(() => {
    onEditingChange?.(dirtyCount > 0 || save.isPending);
  }, [dirtyCount, save.isPending, onEditingChange]);
  useEffect(() => () => onEditingChange?.(false), [onEditingChange]);
  const saveFields = useCallback(
    async (changes: Record<string, unknown>) => {
      if (!expectedVersion) throw new Error('Reload the current event before saving changes.');
      if ('description' in changes) {
        const problem = reviewDescriptionProblem(changes.description);
        if (problem) throw new Error(problem);
      }
      for (const field of ['website', 'ticket_url']) {
        if (changes[field] && !reviewHttpUrl(changes[field]))
          throw new Error('Enter a valid http:// or https:// event source link.');
      }
      await save.mutateAsync(changes);
      setSaved(true);
    },
    [expectedVersion, save],
  );
  return (
    <section aria-label="What to do" className="mb-6 space-y-4">
      {descriptionIssue && <h3 className="text-base font-bold">Fix description</h3>}
      <p className="font-medium">{guidance.problem}</p>
      {liveness && record && (
        <dl className="grid gap-4 rounded-element bg-muted p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Listed start</dt>
            <dd>{eventStart(record)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Listed location</dt>
            <dd>
              {[record.venue_name, record.address, record.city, record.country]
                .filter(Boolean)
                .join(' · ') || 'Not recorded'}
            </dd>
          </div>
        </dl>
      )}
      {descriptionIssue ? (
        <p className="text-sm leading-relaxed">
          Match the source’s event name, date and venue. Write at least 80 characters describing
          this event using verified details.
        </p>
      ) : liveness ? (
        <p className="text-sm">
          Compare date, time and location with the official source. Confirm only if this occurrence
          is still scheduled.
        </p>
      ) : (
        <ol className="list-decimal space-y-2 pl-6 text-sm leading-relaxed">
          {guidance.checks.map((check) => (
            <li key={check}>{check}</li>
          ))}
        </ol>
      )}

      {!!sources.length && (
        <div aria-label="Repair sources" className="flex flex-wrap gap-4">
          {sources.slice(0, 3).map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center text-sm underline underline-offset-4"
            >
              Open {new URL(source.url).hostname.replace(/^www\./, '')}
            </a>
          ))}
        </div>
      )}
      {!sources.length && record && !context.isLoading && !context.isError && (
        <p className="text-sm text-muted-foreground">
          No organiser or ticket link is recorded. Find an official source before adding details;
          otherwise leave this open or accept a permitted exception with a note.
        </p>
      )}
      {context.isLoading && fieldsKey ? (
        <p role="status">Loading current event fields…</p>
      ) : record && fieldsKey ? (
        <details open={descriptionIssue || undefined}>
          <summary className="cursor-pointer text-sm font-medium">Correct event details</summary>
          <StructuredFieldEditor
            data={editable}
            entityType="event"
            includeEmpty
            inferLocation={false}
            preserveDraftsOnRefresh
            heading="Edit reported fields"
            saveLabel="Save changes"
            description="Saves changes to the live event. Resolve the finding separately after checking the source."
            saving={save.isPending}
            onDirtyChange={handleDirtyChange}
            onSave={saveFields}
          />
        </details>
      ) : (
        <div className="flex flex-wrap gap-2">
          {item.entity_id && item.entity_table && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => openEditor(item.entity_table!, item.entity_id!)}
            >
              Edit event fields
            </Button>
          )}
        </div>
      )}
      {descriptionIssue && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Description checklist</summary>
          <ol className="mt-4 list-decimal space-y-2 pl-6 leading-relaxed">
            {guidance.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ol>
        </details>
      )}
      {dirtyCount > 0 && (
        <p role="status" className="text-sm font-medium">
          Unsaved changes. Save or discard before switching items.
        </p>
      )}
      {saved && !dirtyCount && (
        <p role="status" className="text-sm font-medium">
          Changes saved. Review the updated event, then resolve the finding below.
        </p>
      )}
      {guidance.link && <OpenItemButton link={guidance.link} />}
    </section>
  );
}

function OpenItemButton({ link }: { link: NonNullable<RepairGuidance['link']> }) {
  const [, setParams] = useSearchParams();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        setParams((current) => {
          const next = new URLSearchParams(current);
          next.set('selected', link.selected);
          return next;
        })
      }
    >
      {link.label}
    </Button>
  );
}
