import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown, KeyRound, LockKeyhole } from '@/components/icons';
import { PasskeyButton } from '@/components/auth/PasskeyButton';
import { ChangePasswordPanel } from '@/components/profile/ChangePasswordPanel';
import { RemovePasskeyButton } from './RemovePasskeyButton';
import { TwoFactorSettings } from './TwoFactorSettings';
import { SubSection } from './fields';

/**
 * Settings → Security: every way to sign in, each with its state and its one
 * action. Passkey, password and two-factor used to be a status overview plus
 * three cards that repeated it; one card now says each thing once.
 */
export function SignInMethods({ hasPasskey }: { hasPasskey: boolean }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle icon={KeyRound}>
          {t('settings.security.methods.title', { defaultValue: 'Sign-in methods' })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <SubSection
          icon={KeyRound}
          title={t('settings.privacy.passkey.label', { defaultValue: 'Passkey' })}
          description={
            hasPasskey
              ? t('settings.privacy.passkey.on', {
                  defaultValue: 'You can sign in with your face, fingerprint or device PIN.',
                })
              : t('settings.privacy.passkey.off', {
                  defaultValue:
                    'Add one to sign in with your face, fingerprint or device PIN instead of a password.',
                })
          }
        >
          <div className="flex flex-wrap items-center gap-4">
            <PasskeyButton mode="enroll" />
            <RemovePasskeyButton />
          </div>
        </SubSection>

        <SubSection
          icon={LockKeyhole}
          title={t('settings.security.methods.password', { defaultValue: 'Password' })}
        >
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="outline" className="group self-start">
                {t('profile.account.changePassword', 'Change password')}
                <ChevronDown
                  className="ms-2 size-4 shrink-0 group-data-[state=open]:rotate-180"
                  aria-hidden="true"
                />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent forceMount className="mt-4 data-[state=closed]:hidden">
              <ChangePasswordPanel />
            </CollapsibleContent>
          </Collapsible>
        </SubSection>

        <TwoFactorSettings />
      </CardContent>
    </Card>
  );
}
