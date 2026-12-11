import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from '@/components/icons';
import { cn } from '@/lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useDeleteReadAlerts } from '@/hooks/useInboxAlertActions';

/**
 * "Delete read" for the alerts lens. Irreversible, so it asks first. The
 * server decides what counts as read and never deletes an `sos` alert.
 */
export function DeleteReadAlertsButton({
  disabled,
  className,
}: {
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const deleteRead = useDeleteReadAlerts();

  const confirm = () => {
    deleteRead.mutate(undefined, {
      onSuccess: (count) =>
        toast({
          title: t('inbox.deleteRead.done', {
            count,
            defaultValue: '{{count}} alerts deleted',
          }),
        }),
      onError: () =>
        toast({
          title: t('inbox.deleteRead.failed', { defaultValue: 'Alerts could not be deleted.' }),
          variant: 'destructive',
        }),
    });
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled || deleteRead.isPending}
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex min-h-8 items-center gap-1 rounded-badge px-2 text-xs font-bold text-muted-foreground transition-colors hover:bg-surface-container hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
          className,
        )}
      >
        <Trash2 size={14} aria-hidden />
        {t('inbox.deleteRead.action', { defaultValue: 'Delete read' })}
      </button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('inbox.deleteRead.title', { defaultValue: 'Delete all read alerts?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('inbox.deleteRead.body', {
                defaultValue:
                  'Read alerts are removed for good. Unread alerts and SOS alerts stay.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>
              {t('inbox.deleteRead.confirm', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
