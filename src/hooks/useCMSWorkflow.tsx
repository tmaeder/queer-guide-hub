/**
 * useCMSWorkflow - Workflow transition hook
 * Manages workflow state transitions with validation, comments, and side effects.
 */

import { useState, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { getContentType } from '@/config/contentTypes';
import { useAuth } from '@/hooks/useAuth';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import type { WorkflowState, CMSContentMetadata, WorkflowTransition } from '@/types/cms';

interface UseCMSWorkflowReturn {
  /** Available transitions for the current state and user role */
  availableTransitions: WorkflowTransition[];
  /** Execute a workflow transition */
  transition: (
    sourceTable: string,
    sourceId: string,
    toState: WorkflowState,
    comment?: string,
  ) => Promise<boolean>;
  /** Loading state */
  isTransitioning: boolean;
  /** Error from last transition attempt */
  error: string | null;
}

// Import transitions inline to avoid circular deps
const workflowTransitions: WorkflowTransition[] = [
  {
    from: 'draft',
    to: 'review',
    label: 'Submit for Review',
    requiredRoles: ['admin', 'moderator', 'editor'],
  },
  {
    from: 'draft',
    to: 'published',
    label: 'Publish Now',
    description: 'Publish after quality clearance',
    requiredRoles: ['admin'],
  },
  {
    from: 'review',
    to: 'published',
    label: 'Approve & Publish',
    requiredRoles: ['admin', 'moderator'],
  },
  {
    from: 'review',
    to: 'draft',
    label: 'Request Changes',
    requiredRoles: ['admin', 'moderator'],
    requiresComment: true,
  },
  { from: 'published', to: 'archived', label: 'Archive', requiredRoles: ['admin', 'moderator'] },
  { from: 'published', to: 'draft', label: 'Unpublish', requiredRoles: ['admin'] },
  {
    from: 'archived',
    to: 'draft',
    label: 'Restore to Draft',
    requiredRoles: ['admin', 'moderator'],
  },
];

const eventDraftArchive: WorkflowTransition = {
  from: 'draft',
  to: 'archived',
  label: 'Archive',
  requiredRoles: ['admin', 'moderator'],
};

const transitionsFor = (table?: string) =>
  table === 'events' ? [...workflowTransitions, eventDraftArchive] : workflowTransitions;

export function useCMSWorkflow(
  currentState?: WorkflowState,
  contentTable?: string,
): UseCMSWorkflowReturn {
  const { user } = useAuth();
  const { isAdmin, isModerator } = useAdminRoles();
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Determine user's roles (memoized to keep useCallback deps stable)
  const userRoles = useMemo(() => {
    const roles: string[] = [];
    if (isAdmin) roles.push('admin');
    if (isModerator) roles.push('moderator');
    if (isAdmin || isModerator) roles.push('editor');
    return roles;
  }, [isAdmin, isModerator]);

  // Get available transitions
  const availableTransitions = currentState
    ? transitionsFor(contentTable).filter(
        (t) => t.from === currentState && t.requiredRoles.some((role) => userRoles.includes(role)),
      )
    : [];

  const transition = useCallback(
    async (
      sourceTable: string,
      sourceId: string,
      toState: WorkflowState,
      comment?: string,
    ): Promise<boolean> => {
      if (!user || !currentState) return false;

      // Validate transition exists
      const trans = transitionsFor(sourceTable).find(
        (t) => t.from === currentState && t.to === toState,
      );
      if (!trans) {
        setError(`Invalid transition from ${currentState} to ${toState}`);
        return false;
      }

      // Check role permission
      if (!trans.requiredRoles.some((role) => userRoles.includes(role))) {
        setError(`You don't have permission for this action`);
        return false;
      }

      // Check comment requirement
      if (trans.requiresComment && !comment?.trim()) {
        setError('A comment is required for this action');
        return false;
      }

      setIsTransitioning(true);
      setError(null);
      let eventLifecycleApplied = false;

      try {
        // Event archive/restore has a real native state. A refusal must not
        // create sidecar metadata or audit comments falsely claiming success.
        if (sourceTable === 'events' && (toState === 'archived' || currentState === 'archived')) {
          const archive = toState === 'archived';
          const { data, error: lifecycleError } = await untypedRpc<{
            archived?: boolean;
            restored?: boolean;
          }>(
            archive ? 'archive_entity' : 'restore_entity',
            archive
              ? { p_type: 'event', p_id: sourceId, p_reason: comment?.trim() || null }
              : { p_type: 'event', p_id: sourceId },
          );
          if (lifecycleError || (archive ? data?.archived !== true : data?.restored !== true)) {
            throw new Error(lifecycleError?.message ?? 'Event lifecycle action was not applied.');
          }
          eventLifecycleApplied = true;
        }
        // Build metadata updates
        const metaUpdates: Partial<CMSContentMetadata> = {
          workflow_state: toState,
          last_edited_by: user.id,
          last_edited_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        // Side effects
        if (toState === 'published') {
          metaUpdates.published_at = new Date().toISOString();
          metaUpdates.published_by = user.id;
          metaUpdates.scheduled_publish_at = undefined;
        }

        // Upsert cms_content_metadata
        const { error: metaError } = await supabase.from('cms_content_metadata' as 'venues').upsert(
          {
            source_table: sourceTable,
            source_id: sourceId,
            ...metaUpdates,
          },
          {
            onConflict: 'source_table,source_id',
          },
        );

        if (metaError) throw metaError;

        // cms_pages is the one type whose public route filters on its OWN
        // workflow_state column (useCMSPage: .eq('workflow_state','published')),
        // and no trigger mirrors the sidecar onto it. Publishing used to write
        // the sidecar only, so the editor said Published while the page stayed
        // hidden (and the list, which reads the row, said the opposite).
        if (sourceTable === 'cms_pages') {
          const rowPatch: Record<string, unknown> = { workflow_state: toState };
          if (toState === 'published') rowPatch.published_at = metaUpdates.published_at;
          const { error: rowError } = await supabase
            .from('cms_pages' as 'venues')
            .update(rowPatch as never)
            .eq('id', sourceId);
          if (rowError) throw rowError;
        }

        // The sidecar records the workflow decision. It does NOT hide anything:
        // no public query reads cms_content_metadata, and only cms_pages has a
        // real workflow_state column — so before this, "Archive" on a venue
        // changed nothing at all. The entity's own archive state lives in a
        // different column per type (review_status / shell_status / status), and
        // archive_entity holds those semantics plus the prior-state snapshot its
        // restore counterpart reads.
        //
        // Best-effort by design: a type with no archived state (hotels, news,
        // countries, groups have no column that can express one) raises
        // unsupported_type, and that must not fail the workflow transition the
        // admin actually asked for. The sidecar stays the record either way.
        const lifecycle = getContentType(sourceTable)?.lifecycle;
        // Unified organisations synchronize public status inside the metadata transaction.
        if (
          sourceTable !== 'organizations' &&
          sourceTable !== 'events' &&
          lifecycle?.archive &&
          (toState === 'archived' || currentState === 'archived')
        ) {
          const fn = toState === 'archived' ? 'archive_entity' : 'restore_entity';
          const args =
            fn === 'archive_entity'
              ? { p_type: lifecycle.type, p_id: sourceId, p_reason: comment?.trim() || null }
              : { p_type: lifecycle.type, p_id: sourceId };
          const { error: lifecycleError } = await untypedRpc(fn, args);
          if (lifecycleError) {
            console.error(`${fn} failed for ${sourceTable}/${sourceId}`, lifecycleError);
          }
        }

        // Write review comment if provided
        if (comment?.trim()) {
          const commentType =
            toState === 'published'
              ? 'approval'
              : toState === 'draft' && currentState === 'review'
                ? 'change_request'
                : 'comment';

          await supabase.from('cms_review_comments' as 'venues').insert({
            source_table: sourceTable,
            source_id: sourceId,
            body: comment.trim(),
            comment_type: commentType,
            created_by: user.id,
          });
        }

        // Write audit log
        await supabase.from('cms_audit_log' as 'venues').insert({
          source_table: sourceTable,
          source_id: sourceId,
          action: `workflow_${currentState}_to_${toState}`,
          actor_id: user.id,
          changes: { from: currentState, to: toState },
          metadata: comment ? { comment } : {},
          timestamp: new Date().toISOString(),
        });

        return true;
      } catch (err) {
        console.error('Workflow transition error:', err);
        const message = (err as Error).message;
        setError(
          eventLifecycleApplied
            ? `Event lifecycle changed, but workflow metadata could not be saved: ${message}`
            : message,
        );
        // The native event action succeeded; reload its authoritative row even
        // if secondary workflow bookkeeping failed.
        return eventLifecycleApplied;
      } finally {
        setIsTransitioning(false);
      }
    },
    [user, currentState, userRoles],
  );

  return {
    availableTransitions,
    transition,
    isTransitioning,
    error,
  };
}
