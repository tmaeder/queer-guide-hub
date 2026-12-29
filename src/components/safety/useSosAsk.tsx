import { useState } from 'react';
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
import { buttonVariants } from '@/components/ui/button';
import { useSosContacts } from '@/hooks/useSosContacts';
import { cn } from '@/lib/utils';

interface SosQuestion {
  userId: string;
  name?: string | null;
  /** Sending a friend request, or accepting one. */
  when: 'request' | 'accept';
  /** Sends or accepts the request. */
  run: () => Promise<{ error: unknown }>;
}

/**
 * Asks "should they get your SOS?" before a friend request is sent or accepted.
 * Cancel does nothing at all. Render `sosDialog` once in the calling component.
 */
export function useSosAsk() {
  const { t } = useTranslation();
  const { setContact } = useSosContacts();
  const [question, setQuestion] = useState<SosQuestion | null>(null);
  // Kept while the dialog closes, so its text does not change on the way out.
  const [open, setOpen] = useState(false);

  const answer = async (yes: boolean) => {
    if (!question) return;
    const { userId, run } = question;
    // "No" comes first: if it cannot be saved, there must be no new friend who
    // gets the SOS by default. "Yes" needs the request to exist.
    if (!yes && !(await setContact(userId, false))) return;
    const { error } = await run();
    if (yes && !error) await setContact(userId, true);
  };

  const name = question?.name || t('sos.ask.someone', 'this person');
  const accept = question?.when === 'accept';

  const sosDialog = (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('sos.ask.title', { name, defaultValue: 'Should {{name}} get your SOS?' })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('sos.ask.body', {
              name,
              defaultValue:
                'If you send an SOS, {{name}} is alerted right away and sees your location if available.',
            })}{' '}
            {!accept && t('sos.ask.pending', 'This applies once your friend request is accepted.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:justify-start sm:space-x-0">
          <AlertDialogAction onClick={() => void answer(true)}>
            {accept
              ? t('sos.ask.yesAccept', 'Yes, and accept')
              : t('sos.ask.yesSend', 'Yes, and send request')}
          </AlertDialogAction>
          <AlertDialogAction
            onClick={() => void answer(false)}
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            {accept
              ? t('sos.ask.noAccept', 'No, just accept')
              : t('sos.ask.noSend', 'No, just send request')}
          </AlertDialogAction>
          <AlertDialogCancel className="mt-0 border-0 bg-transparent">
            {t('common.cancel', 'Cancel')}
          </AlertDialogCancel>
        </AlertDialogFooter>
        <p className="text-center text-xs text-muted-foreground">
          {t('sos.ask.hint', 'You can change this any time under Profile → SOS contacts.')}
        </p>
      </AlertDialogContent>
    </AlertDialog>
  );

  return {
    askSos: (next: SosQuestion) => {
      setQuestion(next);
      setOpen(true);
    },
    sosDialog,
  };
}
