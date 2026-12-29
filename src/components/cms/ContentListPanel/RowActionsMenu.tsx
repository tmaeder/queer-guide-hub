/**
 * One menu per row in the registry-driven admin list: Edit, the type's own
 * `rowActions`, View live, and Archive / Restore / Delete. It sits at the start
 * of the row so it stays in reach when a wide table scrolls sideways.
 *
 * Before this, `/admin/content/:type` had no delete at any level across 26
 * content types, and its Archive button wrote `workflow_state` into the
 * `cms_content_metadata` sidecar — a table no public query reads and the list
 * itself does not join, so archiving a venue changed nothing.
 *
 * Actions go through `archive_entity` / `restore_entity` / `delete_entity`,
 * which hold the per-type semantics and write `admin_lifecycle_audit`.
 */
import { useState } from 'react';
import { RestoreLegacyTheatreOccurrenceDialog } from '@/components/admin/events/RestoreLegacyTheatreOccurrenceDialog';
import {
  Archive,
  ArchiveRestore,
  CircleCheck,
  Edit,
  Menu,
  SquareArrowOutUpRight,
  Trash2,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useEntityLifecycle, isArchived, TRASH_RETENTION_DAYS } from '@/hooks/useEntityLifecycle';
import { useAdminEditMode } from '@/hooks/useAdminEditMode';
import { useInlineSave } from '@/hooks/useInlineSave';
import { livePath } from '@/lib/cmsLinks';
import type { ContentTypeConfig } from '@/types/cms';
import { resolveStatusField, type ListItem } from './types';

interface RowActionsMenuProps {
  item: ListItem;
  config: ContentTypeConfig | null;
  onEdit: () => void;
  onDone: () => void;
}

export function RowActionsMenu({ item, config, onEdit, onDone }: RowActionsMenuProps) {
  const lifecycle = config?.lifecycle;
  const { archive, restore, remove, busy } = useEntityLifecycle(lifecycle);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reason, setReason] = useState('');
  const [restoreOccurrence, setRestoreOccurrence] = useState(false);

  const { id } = item;
  const { isAdmin } = useAdminEditMode();
  const { save, saving } = useInlineSave(item.contentType, id);
  // The list has no Status column on desktop, so its inline edit lives here.
  const statusName = resolveStatusField(item.raw, config);
  const statusField = config?.fields?.find((f) => f.name === statusName);
  const canSetStatus =
    isAdmin && !!statusField?.options?.length && !statusField.readOnly && !statusField.virtual;
  const row = item.raw ?? {};
  const title = item.title || id;
  const canReviewOccurrenceRestore =
    isAdmin &&
    item.contentType === 'events' &&
    !!row.duplicate_of_id &&
    row.data_source === 'siegessaeule' &&
    ['theater', 'comedy'].includes(String(row.event_type));
  const archived = isArchived(row, lifecycle);
  const canArchive = Boolean(lifecycle?.archive);
  const canDelete = Boolean(lifecycle) && lifecycle?.deletable !== false;
  const customActions = (config?.rowActions ?? []).filter((a) => !a.visible || a.visible(row));
  // Null when the row has no public page: an unpublishable row, or a type
  // without pages.
  const href = livePath(item.contentType, row);

  const run = async (fn: Promise<boolean>) => {
    if (await fn) onDone();
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-10 w-10 p-0"
            aria-label={`Actions for ${title}`}
          >
            <Menu size={18} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem className="gap-2" onSelect={onEdit}>
            <Edit size={15} aria-hidden="true" /> Edit
          </DropdownMenuItem>
          {canSetStatus && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2" disabled={saving}>
                <CircleCheck size={15} aria-hidden="true" /> {statusField.label}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={String(row[statusField.name] ?? '')}
                  onValueChange={(value) =>
                    void run(save({ field: statusField, value }).then((r) => r.success))
                  }
                >
                  {statusField.options!.map((option) => (
                    <DropdownMenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {customActions.map((action) => {
            const ActionIcon = action.icon;
            return (
              <DropdownMenuItem
                key={action.id}
                className="gap-2"
                onSelect={() => action.onSelect(row)}
              >
                <ActionIcon size={15} aria-hidden="true" /> {action.label}
              </DropdownMenuItem>
            );
          })}
          {href && (
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => window.open(href, '_blank', 'noopener')}
            >
              <SquareArrowOutUpRight size={15} aria-hidden="true" /> View live
            </DropdownMenuItem>
          )}
          {canReviewOccurrenceRestore && (
            <DropdownMenuItem className="gap-2" onSelect={() => setRestoreOccurrence(true)}>
              <ArchiveRestore size={15} aria-hidden="true" /> Review separate occurrence restoration
            </DropdownMenuItem>
          )}
          {canArchive && !archived && (
            <DropdownMenuItem
              className="gap-2"
              disabled={busy}
              title="Hides it from the site, reversible"
              onSelect={() => void run(archive(id))}
            >
              <Archive size={15} aria-hidden="true" /> Archive
            </DropdownMenuItem>
          )}
          {canArchive && archived && (
            <DropdownMenuItem
              className="gap-2"
              disabled={busy}
              title="Comes back unpublished for review"
              onSelect={() => void run(restore(id))}
            >
              <ArchiveRestore size={15} aria-hidden="true" /> Restore
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem
              className="gap-2 text-destructive"
              disabled={busy}
              onSelect={() => setConfirmDelete(true)}
            >
              <Trash2 size={15} aria-hidden="true" /> Delete…
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {restoreOccurrence && canReviewOccurrenceRestore && (
        <RestoreLegacyTheatreOccurrenceDialog
          dropId={id}
          onClose={() => setRestoreOccurrence(false)}
          onRestored={onDone}
        />
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {canArchive && !archived
                ? 'Archiving hides it from the site and can be undone at any time. Delete removes the row.'
                : 'This removes the row.'}{' '}
              A full copy is kept for {TRASH_RETENTION_DAYS} days so it can be restored — but only
              the row itself. Anything that cascaded away with it, and images or search embeddings a
              cleanup job has since reclaimed, do not come back.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2">
            <Label htmlFor="lifecycle-reason" className="text-xs">
              Reason (recorded in the audit log)
            </Label>
            <Input
              id="lifecycle-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this being deleted?"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              disabled={busy}
              onClick={async () => {
                if (await remove(id, reason.trim() || undefined)) {
                  setConfirmDelete(false);
                  setReason('');
                  onDone();
                }
              }}
              style={{
                backgroundColor: 'hsl(var(--destructive))',
                color: 'hsl(var(--track-ring))',
              }}
            >
              {busy ? 'Deleting…' : 'Delete'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
