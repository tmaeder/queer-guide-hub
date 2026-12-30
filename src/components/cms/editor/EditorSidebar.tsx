/**
 * EditorSidebar - Right sidebar with collapsible panels.
 * Renders stacked panels: WorkflowPanel, SEOPanel, MediaPanel, RevisionPanel.
 * Each panel is collapsible with Accordion-like UI.
 */

import { useState, useEffect } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { ChevronDown, FileText, Clock, History } from '@/components/icons';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WorkflowPanel } from './WorkflowPanel';
import { SEOPanel } from './SEOPanel';
import { QualityPanel } from './QualityPanel';
import { PersonalityNotesPanel } from './PersonalityNotesPanel';
import { PersonalityAttachmentsPanel } from './PersonalityAttachmentsPanel';
import { useContentRevisions, type ContentRevision } from '@/hooks/useContentRevisions';
import { RevisionHistorySheet } from '@/components/admin/RevisionHistorySheet';
import { PipelineInspector } from '@/components/admin/audit/PipelineInspector';
import { useCMSMedia } from '@/hooks/useCMSMedia';
import { getContentType } from '@/config/contentTypeRegistry';
import type { CMSContentMetadata, CMSMediaAttachment, FieldGroup } from '@/types/cms';
import type { MetadataLoadStatus } from '@/lib/cms/publication';
import { cn } from '@/lib/utils';

interface EditorSidebarProps {
  contentType: string;
  itemId: string | null;
  metadata: CMSContentMetadata | null;
  /** Whether the sidecar read succeeded — a failed read is not "no sidecar". */
  metadataStatus: MetadataLoadStatus;
  /** The record as last saved — the authority on publication. */
  savedRecord?: Record<string, unknown>;
  /** Switch the form to a field-group tab (SEO preview → SEO fields). */
  onJumpToGroup?: (group: FieldGroup) => void;
  /** Current field values, for the proactive QualityPanel. */
  dirty?: boolean;
  qualitySource?: Record<string, unknown>;
  /** Apply an AI-suggested field value to the editor. */
  onApplyField?: (field: string, value: unknown) => void;
  /** Switch the editor to the field group that owns `field`. */
  onJumpToField?: (field: string) => void;
  /** Auto-run quality review on open (cockpit mode). */
  autoRunQuality?: boolean;
  onWorkflowChange?: () => Promise<void>;
  /** Save unsaved edits before a publish transition; false aborts it. */
  ensureSaved?: () => Promise<boolean>;
}

interface PanelProps {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  badge?: number;
  children: React.ReactNode;
}

function Panel({ title, open, onOpenChange, badge, children }: PanelProps) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <div className="border-b border-border-hairline overflow-hidden">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full min-h-11 flex items-center justify-between px-4 py-2 hover:bg-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{title}</span>
              {badge !== undefined && badge > 0 && (
                <Badge variant="secondary" className="h-5 text-xs2 font-semibold px-1.5">
                  {badge}
                </Badge>
              )}
            </div>
            <ChevronDown className={cn('transition-transform', open && 'rotate-180')} size={18} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 pt-0">{children}</div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export function EditorSidebar({
  contentType,
  itemId,
  metadata,
  metadataStatus,
  savedRecord,
  onJumpToGroup,
  dirty,
  qualitySource,
  onApplyField,
  onJumpToField,
  autoRunQuality,
  onWorkflowChange,
  ensureSaved,
}: EditorSidebarProps) {
  const config = getContentType(contentType);
  const showQuality = Boolean(onApplyField && onJumpToField);

  // Accordion expanded states
  const [expandedPanels, setExpandedPanels] = useState<Record<string, boolean>>({
    quality: true,
    workflow: true,
    seo: false,
    media: false,
    revisions: false,
    // Closed by default and lazy: the timeline is a ten-source union and there
    // is no reason to run it for an editor who only came to fix a typo.
    pipeline: false,
    notes: false,
    attachments: false,
  });

  // Revisions. Reads `content_revisions` — the trigger-written trail — so the
  // sidebar and the sheet reachable from a public page show the same history
  // rather than two different ideas of it.
  const { revisions, loading: revisionsLoading, load: loadRevisions } = useContentRevisions();
  const [historyOpen, setHistoryOpen] = useState(false);

  // Media hook
  const { loading: mediaLoading, getAttachments } = useCMSMedia();

  const [attachments, setAttachments] = useState<CMSMediaAttachment[]>([]);

  // Load revisions and media when panel opens
  useEffect(() => {
    if (expandedPanels.revisions && itemId && config) {
      loadRevisions(config.tableName, itemId);
    }
  }, [expandedPanels.revisions, itemId, config, loadRevisions]);

  useEffect(() => {
    if (expandedPanels.media && itemId && config) {
      getAttachments(config.tableName, itemId).then(setAttachments);
    }
  }, [expandedPanels.media, itemId, config, getAttachments]);

  const setPanel = (panel: string) => (open: boolean) => {
    setExpandedPanels((prev) => ({ ...prev, [panel]: open }));
  };

  return (
    <div className="rounded-container bg-card p-4 flex flex-col gap-1 shadow-soft">
      {/* Quality Panel (AI review) */}
      {showQuality && (
        <Panel title="Quality" open={expandedPanels.quality} onOpenChange={setPanel('quality')}>
          <QualityPanel
            contentType={contentType}
            recordId={itemId}
            key={contentType + itemId}
            dirty={dirty}
            savedRecord={savedRecord}
            onApplyField={onApplyField!}
            onJumpToField={onJumpToField!}
            autoRun={autoRunQuality}
          />
        </Panel>
      )}

      {/* Workflow Panel */}
      <Panel title="Workflow" open={expandedPanels.workflow} onOpenChange={setPanel('workflow')}>
        <WorkflowPanel
          contentType={contentType}
          itemId={itemId}
          record={savedRecord ?? qualitySource}
          metadata={metadata}
          metadataStatus={metadataStatus}
          onWorkflowChange={onWorkflowChange}
          ensureSaved={ensureSaved}
        />
      </Panel>

      {/* Internal notes + evidence attachments (personalities only) */}
      {(contentType === 'personalities' || contentType === 'personality') && (
        <>
          <Panel
            title="Internal notes"
            open={expandedPanels.notes}
            onOpenChange={setPanel('notes')}
          >
            <PersonalityNotesPanel personalityId={itemId} />
          </Panel>
          <Panel
            title="Attachments"
            open={expandedPanels.attachments}
            onOpenChange={setPanel('attachments')}
          >
            <PersonalityAttachmentsPanel personalityId={itemId} />
          </Panel>
        </>
      )}

      {/* SEO Panel */}
      <Panel title="Search preview" open={expandedPanels.seo} onOpenChange={setPanel('seo')}>
        {config && (
          <SEOPanel config={config} data={qualitySource ?? {}} onJumpToGroup={onJumpToGroup} />
        )}
      </Panel>

      {/* Media Panel */}
      <Panel
        title="Attached files"
        open={expandedPanels.media}
        onOpenChange={setPanel('media')}
        badge={attachments.length}
      >
        <p className="mb-2 text-xs text-muted-foreground">
          Files linked to this record in the media library. Images shown on the page are set in the
          form’s image fields.
        </p>
        {!itemId ? (
          <p className="text-sm text-muted-foreground">Save this record once to attach files.</p>
        ) : mediaLoading ? (
          <div className="flex items-center justify-center py-4">
            <TrackLoader size={24} label="Loading" />
          </div>
        ) : attachments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No files attached.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {attachments.map((att) => (
              <div key={att.id} className="flex items-center gap-2 p-2 rounded-element bg-muted/40">
                {att.media?.mime_type?.startsWith('image/') ? (
                  <img
                    src={
                      att.media.storage_bucket === 'r2'
                        ? (att.media.source_url ?? undefined)
                        : att.media.storage_path
                    }
                    alt={att.media.original_filename}
                    className="w-10 h-10 rounded-element object-contain flex-shrink-0"
                  />
                ) : (
                  <div className="flex items-center justify-center flex-shrink-0 bg-muted rounded-element w-10 h-10">
                    <FileText className="text-muted-foreground" size={16} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium block overflow-hidden text-ellipsis whitespace-nowrap">
                    {att.media?.original_filename ?? 'Unknown'}
                  </p>
                  <p className="text-xs text-muted-foreground">{att.media_role}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Revisions Panel */}
      <Panel
        title="Change history"
        open={expandedPanels.revisions}
        onOpenChange={setPanel('revisions')}
      >
        <p className="mb-2 text-xs text-muted-foreground">
          Every saved change to this record, by people and automated jobs. Revert single fields from
          here.
        </p>
        {!itemId ? (
          <p className="text-sm text-muted-foreground">
            Save the item first to see revision history.
          </p>
        ) : revisionsLoading ? (
          <div className="flex items-center justify-center py-4">
            <TrackLoader size={24} label="Loading" />
          </div>
        ) : revisions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No revisions recorded for this record yet.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="max-h-64 overflow-auto flex flex-col gap-1.5">
              {revisions.slice(0, 8).map((rev) => (
                <RevisionEntry key={rev.id} revision={rev} />
              ))}
            </div>
            {/* The diff and the per-field revert live in the sheet, which is
                the same component the public page opens — one history surface,
                not two that drift. */}
            <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
              <History size={14} className="mr-1.5" />
              Compare and revert
            </Button>
          </div>
        )}
      </Panel>
      {/* Pipeline & audit — what the machine did, in plain language.
          Sits below Revisions deliberately: Revisions answers "what changed",
          this answers "why, and on whose evidence". Rendered only when the
          panel is open so the union does not run on every editor open.
          `config.tableName` is the plural name audit_entity_registry keys on;
          a type with no registry row gets a loud error from the RPC rather
          than an empty panel that reads as "nothing ever happened". */}
      <Panel
        title="Import & automation log"
        open={expandedPanels.pipeline}
        onOpenChange={setPanel('pipeline')}
      >
        <p className="mb-2 text-xs text-muted-foreground">
          Which sources and pipeline steps produced or checked this record, and why.
        </p>
        {!itemId || !config ? (
          <p className="text-sm text-muted-foreground">
            Save this record first. There is no history until it exists.
          </p>
        ) : expandedPanels.pipeline ? (
          <PipelineInspector entityType={config.tableName} entityId={itemId} limit={120} />
        ) : null}
      </Panel>

      {itemId && config && (
        <RevisionHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          contentType={contentType}
          contentId={itemId}
        />
      )}
    </div>
  );
}

// ── Revision Entry ─────────────────────────────────────────────────

function RevisionEntry({ revision }: { revision: ContentRevision }) {
  const date = formatRevisionDate(revision.created_at);
  // Most rows in this corpus are machine writes, so "who" is the first thing
  // worth reading, not a footnote.
  const authorName =
    revision.actor_kind === 'human'
      ? (revision.author?.display_name ?? revision.author?.email ?? 'Admin')
      : (revision.actor ?? 'Automated');

  return (
    <div className="flex items-start gap-2 p-2 rounded-element hover:bg-muted/40 transition-colors">
      <div className="flex items-center justify-center flex-shrink-0 mt-0.5 rounded-full bg-muted w-8 h-8">
        <Clock className="text-muted-foreground" size={14} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold">
            {revision.op === 'I' ? 'Created' : revision.op === 'D' ? 'Deleted' : 'Updated'}
          </span>
          <span className="text-xs text-muted-foreground">{date}</span>
        </div>
        <p className="text-xs text-muted-foreground block overflow-hidden text-ellipsis whitespace-nowrap">
          {revision.changed_fields.join(', ')}
        </p>
        <p className="text-2xs text-muted-foreground">by {authorName}</p>
      </div>
    </div>
  );
}

// ── Utility ──────────────────────────────────────────────────────────

function formatRevisionDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHr = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHr / 24);

    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHr < 24) return `${diffHr}h ago`;
    if (diffDay < 7) return `${diffDay}d ago`;

    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}
