import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

/** Removes the account's passkeys so a new one can be set up. Renders nothing without one. */
export function RemovePasskeyButton() {
  const { hasPasskey, removePasskey } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [removing, setRemoving] = useState(false);

  if (!hasPasskey) return null;

  const handleRemove = async () => {
    setRemoving(true);
    const { error } = await removePasskey();
    setRemoving(false);
    if (error) {
      toast({
        title: t('settings.privacy.passkey.removeFailed', { defaultValue: 'Passkey not removed' }),
        description: t('auth.passkeyButton.tryAgain', { defaultValue: 'Try again.' }),
        variant: 'destructive',
      });
      return;
    }
    toast({
      title: t('settings.privacy.passkey.removed', { defaultValue: 'Passkey removed' }),
      description: t('settings.privacy.passkey.removedBody', {
        defaultValue: 'You can now set up a new one.',
      }),
    });
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={removing}>
          {t('settings.privacy.passkey.remove', { defaultValue: 'Remove passkey' })}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('settings.privacy.passkey.removeTitle', { defaultValue: 'Remove your passkey?' })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('settings.privacy.passkey.removeBody', {
              defaultValue:
                'You will sign in with your password until you set up a new passkey. No password? Use “Forgot password” on the sign-in page.',
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel', 'Cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={handleRemove}>
            {t('settings.privacy.passkey.removeConfirm', { defaultValue: 'Remove' })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
