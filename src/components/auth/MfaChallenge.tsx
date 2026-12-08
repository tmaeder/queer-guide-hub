import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldCheck } from '@/components/icons';
import { verifyTwoFactorCode } from '@/hooks/useAccountSecurity';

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verifyTwoFactorCode(code.trim());
    } catch {
      setError(
        t('auth.mfa.wrongCode', { defaultValue: 'That code did not work. Try the current one.' }),
      );
      setCode('');
    } finally {
      setBusy(false);
    }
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
          {t('auth.mfa.body', {
            defaultValue: 'Open your authenticator app and enter the 6-digit code for Queer Guide.',
          })}
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mfa-code">{t('auth.mfa.codeLabel', { defaultValue: 'Code' })}</Label>
          <Input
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
          {error && (
            <p id="mfa-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" disabled={busy || code.length !== 6} loading={busy}>
          {t('auth.mfa.verify', { defaultValue: 'Verify' })}
        </Button>
        <p className="text-xs text-muted-foreground">
          {t('auth.mfa.lost', {
            defaultValue:
              'Lost your authenticator app? Sign out, then contact us through the contact page and we will remove two-factor sign-in from your account.',
          })}
        </p>
        <Button type="button" variant="ghost" onClick={onSignOut}>
          {t('auth.mfa.signOut', { defaultValue: 'Sign out' })}
        </Button>
      </form>
    </main>
  );
}
