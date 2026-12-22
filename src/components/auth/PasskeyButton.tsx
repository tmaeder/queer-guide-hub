import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Button } from '@/components/ui/button';
import { Fingerprint } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

interface PasskeyButtonProps {
  mode: 'enroll' | 'signin';
  variant?: 'default' | 'outline' | 'secondary' | 'ghost';
  onSignedIn?: () => void;
}

export const PasskeyButton = ({ mode, variant = 'outline', onSignedIn }: PasskeyButtonProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const { enrollPasskey, signInWithPasskey, hasPasskey } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();

  const handlePasskeyAction = async () => {
    setIsLoading(true);

    try {
      if (mode === 'enroll') {
        const { error } = await enrollPasskey();
        if (error) {
          toast({
            title: t('auth.passkeyButton.enrollFailed', { defaultValue: 'Passkey not set up' }),
            description:
              error.message || t('auth.passkeyButton.tryAgain', { defaultValue: 'Try again.' }),
            variant: 'destructive',
          });
        } else {
          toast({
            title: t('auth.passkeyButton.enrolled', { defaultValue: 'Passkey added' }),
            description: t('auth.passkeyButton.enrolledBody', {
              defaultValue: 'You can now sign in with your face, fingerprint or device PIN.',
            }),
          });
        }
      } else {
        const { error } = await signInWithPasskey();
        if (error) {
          const code = (error as { code?: string }).code;
          toast({
            title: t('auth.passkeyButton.signInFailed', {
              defaultValue: 'Passkey sign-in did not work',
            }),
            description:
              code === 'unknown_passkey' || code === 'stale_passkey'
                ? t('auth.passkeyButton.stalePasskey', {
                    defaultValue:
                      'This passkey no longer works. Sign in with your password, then set up a new passkey in Settings.',
                  })
                : error.message || t('auth.passkeyButton.tryAgain', { defaultValue: 'Try again.' }),
            variant: 'destructive',
          });
        } else {
          toast({ title: t('auth.passkeyButton.signedIn', { defaultValue: 'Signed in.' }) });
          onSignedIn?.();
        }
      }
    } catch (_error) {
      toast({
        title: t('common.error', 'Error'),
        description: t('auth.passkeyButton.unexpected', {
          defaultValue: 'Something went wrong. Try again.',
        }),
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (mode === 'enroll' && hasPasskey) {
    return null;
  }

  const buttonText =
    mode === 'enroll'
      ? t('auth.passkeyButton.setUp', { defaultValue: 'Set up a passkey' })
      : t('auth.passkeyButton.signIn', { defaultValue: 'Sign in with a passkey' });

  const buttonDescription =
    mode === 'enroll'
      ? t('auth.passkeyButton.setUpHint', { defaultValue: 'Sign in without a password' })
      : t('auth.passkeyButton.signInHint', {
          defaultValue: 'Use your face, fingerprint or device PIN',
        });

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant={variant}
        onClick={handlePasskeyAction}
        disabled={isLoading}
        className="w-full"
      >
        {isLoading ? (
          <TrackLoader size={16} className="mr-2" />
        ) : (
          <Fingerprint className="mr-2 h-4 w-4" />
        )}
        {buttonText}
      </Button>
      <span className="text-xs text-muted-foreground text-center">{buttonDescription}</span>
    </div>
  );
};
