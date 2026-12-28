/**
 * WorkflowPanel - Workflow state display and transition buttons.
 * Shows the current workflow state with a colored badge, available
 * transitions as action buttons, published timestamp, and a visibility
 * level selector. Uses the useCMSWorkflow hook for transition logic.
 */

import { useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Clock, Eye, EyeOff, Lock, Globe, CalendarClock } from '@/components/icons';
import { useCMSWorkflow } from '@/hooks/useCMSWorkflow';
import { upsertCMSContentMetadata, updateRowColumns } from '@/hooks/useCMSContentMetadata';
import {
  publicationLabel,
  resolvePublication,
  sidecarSeedFromRecord,
  transitionAllowed,
  type MetadataLoadStatus,
} from '@/lib/cms/publication';
import { getStateColor, getStateLabel } from '@/config/workflowConfig';
import { getContentType } from '@/config/contentTypeRegistry';
import type {
  CMSContentMetadata,
  WorkflowState,
  VisibilityLevel,
  WorkflowTransition,
} from '@/types/cms';
import { cn } from '@/lib/utils';
import { CommentThread } from '@/components/cms/CommentThread';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface WorkflowPanelProps {
  contentType: string;
  itemId: string | null;
  /** The record as the editor loaded it — the authority on publication. */
  record?: Record<string, unknown>;
  /** The sidecar row (bookkeeping: review, schedule, comments), if any. */
  metadata?: CMSContentMetadata | null;
  metadataStatus?: MetadataLoadStatus;
  onWorkflowChange?: () => Promise<void>;
  /**
   * Save unsaved form edits first. Without this the clicked "Publish" put the
   * LAST SAVED version live while ⌘Enter saved first — two results for one
   * intent.
   */
  ensureSaved?: () => Promise<boolean>;
}

export function WorkflowPanel({
  contentType,
  itemId,
  record,
  metadata: metadataProp = null,
  metadataStatus = 'loaded',
  onWorkflowChange,
  ensureSaved,
}: WorkflowPanelProps) {
  const config = getContentType(contentType);

  // Local copy so writes made here show immediately; reseeded whenever the
  // editor reloads the sidecar.
  const [metadata, setMetadata] = useState<Partial<CMSContentMetadata> | null>(metadataProp);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [seenProp, setSeenProp] = useState(metadataProp);
  if (seenProp !== metadataProp) {
    setSeenProp(metadataProp);
    setMetadata(metadataProp);
  }

  const resolution = resolvePublication({
    contentTypeId: contentType,
    itemId,
    row: record,
    metadata,
    metadataStatus,
  });
  const resolved = resolution.kind === 'resolved' ? resolution : null;
  const currentState: WorkflowState = resolved?.state ?? 'draft';
  const model = resolved?.model ?? 'workflow';
  const isRecordModel = model === 'record';

  const publishedAt = metadata?.published_at ?? (record?.published_at as string | undefined);
  const scheduledPublishAt = metadata?.scheduled_publish_at ?? undefined;
  const [scheduleDraft, setScheduleDraft] = useState<string>(
    scheduledPublishAt ? toLocalInputValue(scheduledPublishAt) : '',
  );
  const [seenSchedule, setSeenSchedule] = useState(scheduledPublishAt);
  if (seenSchedule !== scheduledPublishAt) {
    setSeenSchedule(scheduledPublishAt);
    setScheduleDraft(scheduledPublishAt ? toLocalInputValue(scheduledPublishAt) : '');
  }
  const [savingSchedule, setSavingSchedule] = useState(false);
  const visibility: VisibilityLevel =
    (record?.visibility_level as VisibilityLevel | undefined) ??
    (metadata?.visibility_level as VisibilityLevel | undefined) ??
    'public';

  const {
    availableTransitions: allTransitions,
    transition,
    isTransitioning,
    error: workflowError,
  } = useCMSWorkflow(resolved ? currentState : undefined, config?.tableName);
  const availableTransitions = allTransitions.filter((t) => transitionAllowed(model, t.from, t.to));

  const [commentTarget, setCommentTarget] = useState<WorkflowTransition | null>(null);
  const [commentText, setCommentText] = useState('');

  /**
   * Fields to add when this write would CREATE the sidecar. An upsert onto a
   * missing row takes the column defaults (published/public) and the org and
   * guide triggers copy those onto the entity, so a first write must restate
   * the record's own state. When the sidecar read FAILED we cannot know
   * whether a row exists, so we refuse to write at all.
   */
  const seedForWrite = (): Partial<CMSContentMetadata> | 'blocked' => {
    if (metadataStatus === 'error') return 'blocked';
    if (metadata) return {};
    return sidecarSeedFromRecord(contentType, record) ?? {};
  };

  const handleTransition = async (trans: WorkflowTransition, comment?: string) => {
    if (!itemId || !config) return;
    if (trans.to === 'published' && ensureSaved && !(await ensureSaved())) return;

    const success = await transition(config.tableName, itemId, trans.to, comment);

    if (success) {
      setMetadata((prev) => ({
        ...(prev ?? {}),
        workflow_state: trans.to,
        ...(trans.to === 'published' ? { published_at: new Date().toISOString() } : {}),
      }));
      setCommentTarget(null);
      setCommentText('');
      await onWorkflowChange?.();
    }
  };

  const handleTransitionClick = (trans: WorkflowTransition) => {
    if (trans.requiresComment) {
      setCommentTarget(trans);
      setCommentText('');
    } else {
      handleTransition(trans);
    }
  };

  const writeSidecar = async (patch: Partial<CMSContentMetadata>) => {
    if (!itemId || !config) return false;
    const seed = seedForWrite();
    if (seed === 'blocked') {
      setWriteError(
        'Publication status could not be loaded, so nothing was changed. Reload and try again.',
      );
      return false;
    }
    const { error } = await upsertCMSContentMetadata(config.tableName, itemId, {
      ...seed,
      ...patch,
    });
    if (error) {
      setWriteError(`Could not save: ${error.message}`);
      return false;
    }
    setWriteError(null);
    setMetadata((prev) => ({ ...(prev ?? {}), ...seed, ...patch }));
    return true;
  };

  const handleSaveSchedule = async (next: string | null) => {
    setSavingSchedule(true);
    try {
      // null must reach the DB to clear the schedule; the type models only the set case.
      await writeSidecar({ scheduled_publish_at: next as string });
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleVisibilityChange = async (newVisibility: VisibilityLevel) => {
    if (!itemId || !config) return;
    const ok = await writeSidecar({ visibility_level: newVisibility });
    if (ok && config.tableName === 'cms_pages') {
      // Public CMS routes read the row, not the sidecar.
      const { error } = await updateRowColumns('cms_pages', itemId, {
        visibility_level: newVisibility,
      });
      if (error) setWriteError(`Could not update the page: ${error.message}`);
    }
    if (ok) await onWorkflowChange?.();
  };

  const stateColor = getStateColor(currentState);
  const isNewItem = !itemId;
  const stateLabel =
    resolution.kind === 'new'
      ? 'Not saved yet'
      : resolution.kind === 'loading'
        ? 'Checking…'
        : resolution.kind === 'error'
          ? 'Status unavailable'
          : resolution.kind === 'unknown'
            ? 'No publication record'
            : (resolution.label ?? publicationLabel[currentState] ?? getStateLabel(currentState));

  return (
    <div className="flex flex-col gap-4">
      {/* Current State */}
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-muted-foreground">Publication</p>
        <Badge
          variant="outline"
          role="status"
          data-testid="publication-state"
          className="text-xs font-semibold gap-1.5"
          style={resolved ? { borderColor: stateColor, color: stateColor } : undefined}
        >
          {resolved && (
            <span
              className="inline-block rounded-full"
              style={{ width: 8, height: 8, backgroundColor: stateColor }}
              aria-hidden
            />
          )}
          {stateLabel}
        </Badge>
      </div>
      {resolution.kind === 'error' && (
        <p className="text-xs text-destructive">
          {resolution.message} Nothing has been changed; reload to retry.
        </p>
      )}
      {resolution.kind === 'unknown' && (
        <p className="text-xs text-muted-foreground">
          This type has no publication column and no workflow record yet.
        </p>
      )}
      {resolved && (resolved.inReview || resolved.notes.length > 0) && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {resolved.inReview && <li>Review requested</li>}
          {resolved.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {resolved && isRecordModel && resolved.state !== 'archived' && (
        <p className="text-xs text-muted-foreground">
          {config?.tableName === 'events'
            ? 'Public controls visibility; Archive withdraws the catalogue record without cancelling the event.'
            : 'Live as soon as it is saved. Use Archive to take it off the site.'}
        </p>
      )}

      {/* Transition Buttons */}
      {!isNewItem && availableTransitions.length > 0 && (
        <>
          <hr className="border-border" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-2 text-muted-foreground">
              Actions
            </p>
            <div className="flex flex-col gap-2">
              {availableTransitions.map((trans) => {
                const targetColor = getStateColor(trans.to);
                const isPublish = trans.to === 'published';

                return (
                  <Button
                    key={`${trans.from}-${trans.to}`}
                    variant={isPublish ? 'default' : 'outline'}
                    size="sm"
                    disabled={isTransitioning}
                    onClick={() => handleTransitionClick(trans)}
                    className={cn(
                      'w-full justify-start font-medium normal-case',
                      isPublish && 'bg-foreground hover:bg-foreground text-background',
                    )}
                  >
                    {isTransitioning ? (
                      <TrackLoader size={14} label="Loading" />
                    ) : (
                      <span
                        className="inline-block rounded-full"
                        style={{ width: 8, height: 8, backgroundColor: targetColor }}
                      />
                    )}
                    {isRecordModel && trans.from === 'archived' ? 'Restore' : trans.label}
                  </Button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Comment dialog for transitions that require it */}
      {commentTarget && (
        <>
          <hr className="border-border" />
          <div className="rounded-element p-4 bg-muted">
            <p className="text-sm font-semibold mb-1">{commentTarget.label}</p>
            {commentTarget.description && (
              <p className="text-xs text-muted-foreground block mb-1.5">
                {commentTarget.description}
              </p>
            )}
            <Textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Add a comment explaining the requested changes..."
              rows={2}
              className="mb-1.5 text-sm"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={isTransitioning || !commentText.trim()}
                onClick={() => handleTransition(commentTarget, commentText.trim())}
                className="flex-1 font-medium normal-case"
              >
                {isTransitioning ? 'Processing...' : commentTarget.label}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCommentTarget(null);
                  setCommentText('');
                }}
                className="normal-case"
              >
                Cancel
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Error message */}
      {writeError && (
        <Alert variant="destructive" className="py-1">
          <AlertDescription className="text-xs">{writeError}</AlertDescription>
        </Alert>
      )}
      {workflowError && (
        <Alert variant="destructive" className="py-1">
          <AlertDescription className="text-xs">{workflowError}</AlertDescription>
        </Alert>
      )}

      <hr className="border-border" />

      {/* Scheduled Publish — only where publication is a real switch */}
      {!isNewItem && !isRecordModel && (
        <div>
          <p className="text-xs font-semibold flex items-center gap-1 mb-2 text-muted-foreground">
            <CalendarClock size={12} />
            Scheduled publish
          </p>
          <div className="flex flex-row gap-2 items-center">
            <Input
              type="datetime-local"
              value={scheduleDraft}
              onChange={(e) => setScheduleDraft(e.target.value)}
              className="min-w-0 flex-1 text-sm h-10"
              aria-label="Scheduled publish at"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={savingSchedule || !scheduleDraft}
              onClick={() => handleSaveSchedule(new Date(scheduleDraft).toISOString())}
              className="normal-case"
            >
              {savingSchedule ? '…' : 'Set'}
            </Button>
            {scheduledPublishAt && (
              <Button
                size="sm"
                variant="ghost"
                disabled={savingSchedule}
                onClick={() => {
                  setScheduleDraft('');
                  handleSaveSchedule(null);
                }}
                className="normal-case"
              >
                Clear
              </Button>
            )}
          </div>
          {scheduledPublishAt && (
            <p className="text-xs text-muted-foreground mt-1 block">
              Will publish at {formatDatetime(scheduledPublishAt)}
            </p>
          )}
        </div>
      )}

      <hr className="border-border" />

      {/* Visibility Level — only types whose public routes honour it */}
      {!isRecordModel && (
        <div>
          <p className="text-xs font-semibold flex items-center gap-1 mb-2 text-muted-foreground">
            <Eye size={12} />
            Visibility
          </p>
          <Select
            value={visibility}
            onValueChange={(v) => handleVisibilityChange(v as VisibilityLevel)}
            disabled={isNewItem}
          >
            <SelectTrigger className="text-sm h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="public">
                <div className="flex items-center gap-2">
                  <Globe size={14} className="text-foreground" />
                  <span>Public</span>
                </div>
              </SelectItem>
              <SelectItem value="private">
                <div className="flex items-center gap-2">
                  <EyeOff size={14} style={{ color: 'hsl(var(--muted-foreground))' }} />
                  <span>Private</span>
                </div>
              </SelectItem>
              <SelectItem value="restricted">
                <div className="flex items-center gap-2">
                  <Lock size={14} className="text-destructive" />
                  <span>Restricted</span>
                </div>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Published Timestamp */}
      {publishedAt && (
        <>
          <hr className="border-border" />
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock size={12} aria-hidden />
              Published on Queer Guide
            </p>
            <p className="text-xs font-medium">{formatDatetime(publishedAt)}</p>
          </div>
        </>
      )}

      {/* New item notice */}
      {isNewItem && (
        <p className="text-xs text-muted-foreground">Save once to manage publication.</p>
      )}

      {/* Threaded discussion */}
      {!isNewItem && itemId && config && (
        <>
          <hr className="border-border" />
          <CommentThread
            sourceTable={config.tableName}
            sourceId={itemId}
            emptyHint="No comments yet — leave one to flag changes or approvals."
          />
        </>
      )}
    </div>
  );
}

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDatetime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}
