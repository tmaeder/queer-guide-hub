/**
 * Authoritative publication state for a CMS record.
 *
 * The editor used to read publication from the `cms_content_metadata`
 * sidecar alone and fall back to "Draft" when no sidecar row existed. Most
 * records have none (12.8k live organisations, every city, 15 CMS pages
 * including /privacy), so live, indexable content read as Draft — and the
 * post-save bookkeeping then INSERTED a `draft` sidecar, which DB triggers
 * copy onto `organizations.status` and `guides.status`, i.e. a plain save
 * could unpublish a live record.
 *
 * The rule now: the entity's own row is the authority. The sidecar only
 * carries workflow bookkeeping (review requests, schedule, comments). Where
 * a type has no row-level publication concept the record is live once it
 * exists, and only Archive (which has real per-type semantics via
 * `archive_entity`) changes that.
 *
 * Publication, visibility, lifecycle (an event being cancelled), indexing and
 * verification are deliberately separate outputs here — the audit found them
 * collapsed into one badge.
 */
import { getContentType } from '@/config/contentTypes';
import type { VisibilityLevel, WorkflowState } from '@/types/cms';

/**
 * `workflow` — the row has a real draft/published column and the workflow
 * transitions drive it (directly, or through a DB trigger on the sidecar).
 * `record` — the row is public once it exists; only archive/restore change
 * that. "Publish"/"Unpublish" on such a type would write bookkeeping that
 * hides nothing, so the UI must not offer them.
 */
export type PublicationModel = 'workflow' | 'record';

export interface RecordPublication {
  state: WorkflowState;
  model: PublicationModel;
  /** Visibility as the row stores it, when the row stores one. */
  visibility?: VisibilityLevel;
  /** Effective public label for record types with a separate visibility gate. */
  label?: string;
  /** Secondary facts that are NOT publication: indexing, lifecycle. */
  notes: string[];
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const present = (v: unknown) => v !== null && v !== undefined && v !== '';

function indexNote(row: Record<string, unknown>, notes: string[]) {
  if (row.seo_indexable === false) notes.push('Hidden from search engines');
}

/**
 * Derive publication from the row itself. Returns null when the table has no
 * row-level signal, in which case the caller may fall back to the sidecar.
 */
export function recordPublication(
  contentTypeId: string,
  row: Record<string, unknown> | null | undefined,
): RecordPublication | null {
  if (!row) return null;
  const table = getContentType(contentTypeId)?.tableName ?? contentTypeId;
  const notes: string[] = [];
  const status = str(row.status);

  switch (table) {
    case 'cms_pages': {
      const ws = str(row.workflow_state) as WorkflowState | null;
      if (!ws) return null;
      const visibility = (str(row.visibility_level) as VisibilityLevel | null) ?? undefined;
      if (ws === 'published' && visibility && visibility !== 'public')
        notes.push(`Visible to ${visibility === 'private' ? 'staff only' : 'restricted audience'}`);
      return { state: ws, model: 'workflow', visibility, notes };
    }
    case 'guides': {
      if (!status) return null;
      return { state: status as WorkflowState, model: 'workflow', notes };
    }
    case 'organizations': {
      if (!status) return null;
      const state: WorkflowState =
        status === 'active' ? 'published' : status === 'archived' ? 'archived' : 'draft';
      return { state, model: 'workflow', notes };
    }
    case 'milestones': {
      indexNote(row, notes);
      if (str(row.review_status) === 'pending') notes.push('Awaiting fact review');
      const state: WorkflowState =
        status === 'archived' ? 'archived' : status === 'draft' ? 'draft' : 'published';
      return { state, model: 'record', notes };
    }
    case 'personalities': {
      indexNote(row, notes);
      if (str(row.review_status) === 'archived')
        return { state: 'archived', model: 'record', notes };
      const vis = str(row.visibility);
      return {
        state: vis === 'public' || vis === null ? 'published' : 'draft',
        model: 'record',
        notes,
      };
    }
    case 'marketplace_listings': {
      if (
        present(row.archived_at) ||
        status === 'inactive' ||
        status === 'expired' ||
        status === 'sold'
      )
        return { state: 'archived', model: 'record', notes };
      return { state: status === 'draft' ? 'draft' : 'published', model: 'record', notes };
    }
    case 'marketplace_brands': {
      const state: WorkflowState =
        status === 'approved' ? 'published' : status === 'rejected' ? 'archived' : 'review';
      return { state, model: 'record', notes };
    }
    case 'unified_tags': {
      indexNote(row, notes);
      const state: WorkflowState =
        status === 'deprecated' || status === 'merged' ? 'archived' : 'published';
      return { state, model: 'record', notes };
    }
    case 'events': {
      indexNote(row, notes);
      // Organizer status is not an editorial archive. The public detail
      // routes hide cancelled/unconfirmed occurrences even with Public on.
      if (status && status !== 'active') notes.push(`Event ${status}`);
      if (str(row.review_status) === 'archived')
        return { state: 'archived', model: 'record', notes };
      if (row.is_public === false || status === 'cancelled' || status === 'unconfirmed')
        return { state: 'draft', model: 'record', label: 'Not public', notes };
      return { state: 'published', model: 'record', notes };
    }
    case 'cities':
    case 'countries':
    case 'queer_villages': {
      indexNote(row, notes);
      const shell = str(row.shell_status);
      if (row.duplicate_of_id)
        return { state: 'archived', model: 'record', notes: ['Merged into another place'] };
      if (shell === 'ghost' || shell === 'merged')
        return { state: 'archived', model: 'record', notes };
      return { state: 'published', model: 'record', notes };
    }
    case 'venues': {
      indexNote(row, notes);
      if (row.duplicate_of_id)
        return { state: 'archived', model: 'record', notes: ['Merged into another venue'] };
      return {
        state: str(row.review_status) === 'archived' ? 'archived' : 'published',
        model: 'record',
        notes,
      };
    }
    case 'community_groups':
    case 'news_articles':
    case 'hotels': {
      indexNote(row, notes);
      return { state: present(row.archived_at) ? 'archived' : 'published', model: 'record', notes };
    }
    default:
      return null;
  }
}

export type MetadataLoadStatus = 'loading' | 'loaded' | 'error';

export type PublicationResolution =
  | { kind: 'new' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  /** No row-level signal and no sidecar: say so instead of guessing Draft. */
  | { kind: 'unknown' }
  | {
      kind: 'resolved';
      state: WorkflowState;
      model: PublicationModel;
      source: 'record' | 'workflow';
      label?: string;
      notes: string[];
      /** Sidecar says someone asked for review; shown beside, not instead of, state. */
      inReview: boolean;
    };

export function resolvePublication(input: {
  contentTypeId: string;
  itemId: string | null;
  row: Record<string, unknown> | null | undefined;
  metadata: { workflow_state?: string | null } | null | undefined;
  metadataStatus: MetadataLoadStatus;
}): PublicationResolution {
  const { contentTypeId, itemId, row, metadata, metadataStatus } = input;
  if (!itemId) return { kind: 'new' };
  const rec = recordPublication(contentTypeId, row);
  const sidecarState = (metadata?.workflow_state as WorkflowState | undefined) ?? undefined;
  if (rec) {
    return {
      kind: 'resolved',
      state: rec.state,
      model: rec.model,
      source: 'record',
      ...(rec.label ? { label: rec.label } : {}),
      notes: rec.notes,
      inReview: rec.state !== 'review' && sidecarState === 'review',
    };
  }
  if (metadataStatus === 'loading') return { kind: 'loading' };
  if (metadataStatus === 'error')
    return { kind: 'error', message: 'Could not load publication status.' };
  if (!sidecarState) return { kind: 'unknown' };
  return {
    kind: 'resolved',
    state: sidecarState,
    model: 'workflow',
    source: 'workflow',
    notes: [],
    inReview: false,
  };
}

/**
 * What a NEW sidecar row must say so that creating it changes nothing.
 *
 * Every sidecar write is an upsert, and the column defaults are
 * `published`/`public`; the org and guide triggers then copy that onto the
 * entity. Seeding from the row is what makes "first sidecar write" a no-op on
 * publication. Returns null when the row has no signal — the caller must not
 * create a sidecar then, since any value it picked would be a guess.
 */
export function sidecarSeedFromRecord(
  contentTypeId: string,
  row: Record<string, unknown> | null | undefined,
): { workflow_state: WorkflowState; visibility_level: VisibilityLevel } | null {
  const rec = recordPublication(contentTypeId, row);
  if (!rec) return null;
  return { workflow_state: rec.state, visibility_level: rec.visibility ?? 'public' };
}

/** Labels for the workflow states, in editorial language. */
export const publicationLabel: Record<WorkflowState, string> = {
  draft: 'Draft',
  review: 'In review',
  published: 'Published',
  archived: 'Archived',
};

/**
 * Which workflow transitions make sense for a model. On `record` types a
 * draft/publish switch writes bookkeeping that hides nothing, so only the
 * archive/restore pair (backed by `archive_entity`) is real.
 */
export function transitionAllowed(
  model: PublicationModel,
  from: WorkflowState,
  to: WorkflowState,
): boolean {
  if (model === 'workflow') return true;
  return to === 'archived' || from === 'archived';
}
