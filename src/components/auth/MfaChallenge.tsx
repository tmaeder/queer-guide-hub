import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldCheck } from '@/components/icons';
import { redeemRecoveryCode, verifyTwoFactorCode } from '@/hooks/useAccountSecurity';

/**
 * Shown instead of the app when the member has two-factor sign-in on and this
 * session has not passed it yet. The server refuses that session anyway
 * (mfa_pre_request), so nothing else renders until the code is entered.
 */
export function MfaChallenge({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Lost the authenticator: a one-time recovery code removes it instead.
  const [recovery, setRecovery] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (recovery) {
        const r = await redeemRecoveryCode(code.trim());
        if (r === 'ok') return; // refreshed session: the app renders
        setError(
          r === 'wrong_code'
            ? t('auth.mfa.recoveryWrong', {
                defaultValue: 'That recovery code did not work, or it was already used.',
              })
            : r === 'rate_limited'
              ? t('auth.mfa.recoveryLimited', {
                  defaultValue: 'Too many wrong codes. Try again in an hour.',
                })
              : t('auth.mfa.recoveryUnavailable', {
                  defaultValue: 'Could not check the code right now. Try again in a moment.',
                }),
        );
      } else {
        await verifyTwoFactorCode(code.trim());
      }
    } catch {
      setError(
        t('auth.mfa.wrongCode', { defaultValue: 'That code did not work. Try the current one.' }),
      );
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setRecovery((r) => !r);
    setCode('');
    setError(null);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <form
        onSubmit={submit}
        className="flex w-full max-w-form flex-col gap-4 rounded-panel bg-card p-8 shadow-soft"
      >
        <h1 className="flex items-center gap-2 text-headline">
          <ShieldCheck size={24} aria-hidden />
          {t('auth.mfa.title', { defaultValue: 'Enter your sign-in code' })}
        </h1>
        <p className="text-sm text-muted-foreground">
          {recovery
            ? t('auth.mfa.recoveryBody', {
                defaultValue:
                  'Enter one of the recovery codes you saved when you turned on two-factor sign-in. It turns two-factor sign-in off so you can get in; set it up again afterwards.',
              })
            : t('auth.mfa.body', {
                defaultValue:
                  'Open your authenticator app and enter the 6-digit code for Queer Guide.',
              })}
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mfa-code">
            {recovery
              ? t('auth.mfa.recoveryLabel', { defaultValue: 'Recovery code' })
              : t('auth.mfa.codeLabel', { defaultValue: 'Code' })}
          </Label>
          {recovery ? (
            <Input
              key="recovery"
              id="mfa-code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={11}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              aria-invalid={!!error}
              aria-describedby={error ? 'mfa-error' : undefined}
              className="font-mono"
            />
          ) : (
            <Input
              key="totp"
              id="mfa-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              aria-invalid={!!error}
              aria-describedby={error ? 'mfa-error' : undefined}
            />
          )}
          {error && (
            <p id="mfa-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <Button
          type="submit"
          disabled={
            busy || (recovery ? code.replace(/[^A-Z0-9]/gi, '').length !== 10 : code.length !== 6)
          }
          loading={busy}
        >
          {t('auth.mfa.verify', { defaultValue: 'Verify' })}
        </Button>
        <Button type="button" variant="link" className="self-start px-0" onClick={switchMode}>
          {recovery
            ? t('auth.mfa.useApp', { defaultValue: 'Use my authenticator app instead' })
            : t('auth.mfa.useRecovery', { defaultValue: 'Lost your app? Use a recovery code' })}
        </Button>
        <p className="text-xs text-muted-foreground">
          {t('auth.mfa.lostNoCodes', {
            defaultValue:
              'No recovery codes either? Sign out, then contact us through the contact page and we will remove two-factor sign-in after checking it is you.',
          })}
        </p>
        <Button type="button" variant="ghost" onClick={onSignOut}>
          {t('auth.mfa.signOut', { defaultValue: 'Sign out' })}
        </Button>
      </form>
    </main>
  );
}
