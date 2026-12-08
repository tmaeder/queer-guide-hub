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
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

/** Remembered per browser: a computer that was shared last time still is. */
export const SHARED_COMPUTER_KEY = 'qg-shared-computer';

function readShared(): boolean {
  try {
    return localStorage.getItem(SHARED_COMPUTER_KEY) === '1';
  } catch {
    return false;
  }
}

function writeShared(v: boolean) {
  try {
    if (v) localStorage.setItem(SHARED_COMPUTER_KEY, '1');
    else localStorage.removeItem(SHARED_COMPUTER_KEY);
  } catch {
    // Private mode without storage: the choice just is not remembered.
  }
}

interface Props {
  onCancel: () => void;
  /** `shared` = also erase this browser's message key. */
  onConfirm: (shared: boolean) => void;
}

/**
 * Sign-out asks one question: is this a shared or public computer?
 *
 * Erasing the message key on every sign-out (the behaviour until 2026-12-08)
 * made each sign-out and sign-in look to every contact like a new device, the
 * same warning a real key swap raises. Keeping the key on your own device
 * removes that noise; erasing it stays one tick away where it matters.
 */
export function SignOutDialog({ onCancel, onConfirm }: Props) {
  const { t } = useTranslation();
  const [shared, setShared] = useState(readShared);

  return (
    <AlertDialog open onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('auth.signOutDialog.title', 'Sign out?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {shared
              ? t(
                  'auth.signOutDialog.sharedBody',
                  'Your message key is erased from this browser. Your messages stay readable on your other devices. If you sign in here again, your contacts see that your security code changed, and older messages appear once someone in each chat opens it.',
                )
              : t(
                  'auth.signOutDialog.ownBody',
                  'Your message key stays on this browser, so your messages are ready when you sign back in and your contacts see no security warning. Nobody can read them here without signing in.',
                )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex items-start gap-2.5">
          <Checkbox
            id="sign-out-shared"
            checked={shared}
            onCheckedChange={(v) => setShared(v === true)}
          />
          <Label htmlFor="sign-out-shared" className="text-sm font-medium leading-snug">
            {t(
              'auth.signOutDialog.sharedLabel',
              'This is a shared or public computer: erase my message key here',
            )}
          </Label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              writeShared(shared);
              onConfirm(shared);
            }}
          >
            {t('header.signOut', 'Sign Out')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
