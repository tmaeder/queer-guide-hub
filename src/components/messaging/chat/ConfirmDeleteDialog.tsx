import { useTranslation } from 'react-i18next';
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

/**
 * What is being deleted, and for whom.
 * - message-for-me: hides one message for the current member only.
 * - message-for-everyone: removes the text of the member's own message for all.
 * - conversation: hides the whole history for the current member only.
 */
export type DeleteTarget = 'message-for-me' | 'message-for-everyone' | 'conversation';

interface ConfirmDeleteDialogProps {
  target: DeleteTarget | null;
  /** Other person's display name, for the conversation case. */
  otherName?: string | null;
  onCancel: () => void;
  onConfirm: (target: DeleteTarget) => void;
}

export function ConfirmDeleteDialog({
  target,
  otherName,
  onCancel,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  const { t } = useTranslation();

  const copy = (() => {
    switch (target) {
      case 'message-for-me':
        return {
          title: t('chat.delete.forMeTitle', { defaultValue: 'Delete this message for you?' }),
          body: t('chat.delete.forMeBody', {
            defaultValue: 'It disappears from your view. Everyone else in the chat still sees it.',
          }),
          action: t('chat.delete.forMe', { defaultValue: 'Delete for me' }),
        };
      case 'message-for-everyone':
        return {
          title: t('chat.delete.forEveryoneTitle', {
            defaultValue: 'Delete this message for everyone?',
          }),
          body: t('chat.delete.forEveryoneBody', {
            defaultValue:
              'Everyone in the chat sees "Message deleted" instead. This cannot be undone.',
          }),
          action: t('chat.delete.forEveryone', { defaultValue: 'Delete for everyone' }),
        };
      case 'conversation':
        return {
          title: t('chat.delete.conversationTitle', { defaultValue: 'Delete this conversation?' }),
          body: otherName
            ? t('chat.delete.conversationBodyNamed', {
                name: otherName,
                defaultValue:
                  'The history is deleted for you only. {{name}} keeps it. If a new message arrives, the conversation shows up again with only that message.',
              })
            : t('chat.delete.conversationBody', {
                defaultValue:
                  'The history is deleted for you only. The other people keep it. If a new message arrives, the conversation shows up again with only that message.',
              }),
          action: t('chat.delete.conversation', { defaultValue: 'Delete conversation' }),
        };
      default:
        return null;
    }
  })();

  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:opacity-90"
            onClick={() => target && onConfirm(target)}
          >
            {copy?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
