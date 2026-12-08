import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldCheck } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useRecoveryCodes, useTwoFactor, type Enrollment } from '@/hooks/useAccountSecurity';

/** Settings → Security: authenticator-app (TOTP) two-factor sign-in. */
export function TwoFactorSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { factors, enroll, confirm, remove } = useTwoFactor();
  const [pending, setPending] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  // Fresh recovery codes, shown once and never stored in the browser.
  const [codes, setCodes] = useState<string[] | null>(null);

  const verified = (factors.data ?? []).find((f) => f.status === 'verified');
  const { remaining, generate } = useRecoveryCodes(!!verified);

  const fail = (e: unknown) =>
    toast({
      title: t('common.error', 'Error'),
      description: e instanceof Error ? e.message : String(e),
      variant: 'destructive',
    });

  const makeCodes = async () => {
    try {
      setCodes(await generate.mutateAsync());
    } catch (e) {
      fail(e);
    }
  };

  const codesText = () =>
    [
      t('settings.mfa.codesFileTitle', { defaultValue: 'Queer Guide recovery codes' }),
      t('settings.mfa.codesFileBody', {
        defaultValue: 'Each code works once, if you lose your authenticator app.',
      }),
      '',
      ...(codes ?? []),
    ].join('\n');
  const start = async () => {
    try {
      setPending(await enroll.mutateAsync());
      setCode('');
    } catch (e) {
      fail(e);
    }
  };

  const finish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    try {
      await confirm.mutateAsync({ factorId: pending.factorId, code: code.trim() });
      setPending(null);
      toast({ title: t('settings.mfa.on', { defaultValue: 'Two-factor sign-in is on.' }) });
      // The session is AAL2 now, which generating requires.
      await makeCodes();
    } catch {
      toast({
        title: t('settings.mfa.wrongCode', {
          defaultValue: 'That code did not work. Try the current one.',
        }),
        variant: 'destructive',
      });
    }
  };

  const turnOff = async () => {
    if (!verified) return;
    try {
      await remove.mutateAsync(verified.id);
      toast({ title: t('settings.mfa.off', { defaultValue: 'Two-factor sign-in is off.' }) });
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle icon={ShieldCheck}>
          {t('settings.mfa.title', { defaultValue: 'Two-factor sign-in' })}
          {verified && (
            <Badge variant="secondary" className="ms-2">
              {t('settings.mfa.badgeOn', { defaultValue: 'On' })}
            </Badge>
          )}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('settings.mfa.body', {
            defaultValue:
              'After your password or passkey, enter a code from an authenticator app. Someone who learns your password still cannot get in.',
          })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {verified ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              {t('settings.mfa.onSince', { defaultValue: 'Your authenticator app is set up.' })}
            </p>
            {codes ? (
              <div
                role="region"
                aria-label={t('settings.mfa.codesTitle', { defaultValue: 'Your recovery codes' })}
                className="flex flex-col gap-2 rounded-element bg-muted p-4"
              >
                <p className="text-sm font-medium">
                  {t('settings.mfa.codesTitle', { defaultValue: 'Your recovery codes' })}
                </p>
                <p className="text-xs">
                  {t('settings.mfa.codesHelp', {
                    defaultValue:
                      'Save these somewhere safe that is not this device, such as a password manager. Each one works once if you lose your authenticator app. They are shown only now.',
                  })}
                </p>
                <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm tabular-nums">
                  {codes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void navigator.clipboard?.writeText(codesText())}
                  >
                    {t('settings.mfa.codesCopy', { defaultValue: 'Copy' })}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([codesText()], { type: 'text/plain' }),
                      );
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'recovery-codes.txt';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    {t('settings.mfa.codesDownload', { defaultValue: 'Download' })}
                  </Button>
                  <Button size="sm" onClick={() => setCodes(null)}>
                    {t('settings.mfa.codesSaved', { defaultValue: 'I have saved them' })}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {remaining.data
                  ? t('settings.mfa.codesLeft', {
                      defaultValue:
                        '{{count}} recovery code(s) left. Each works once if you lose your authenticator app.',
                      count: remaining.data,
                    })
                  : t('settings.mfa.codesNone', {
                      defaultValue:
                        'No recovery codes. Without one, losing your authenticator app means contacting us to get back in.',
                    })}
              </p>
            )}
            {!codes && (
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() => void makeCodes()}
                loading={generate.isPending}
              >
                {remaining.data
                  ? t('settings.mfa.codesRenew', {
                      defaultValue: 'Make new recovery codes (old ones stop working)',
                    })
                  : t('settings.mfa.codesMake', { defaultValue: 'Make recovery codes' })}
              </Button>
            )}
            <Button
              variant="outline"
              className="self-start"
              onClick={turnOff}
              loading={remove.isPending}
            >
              {t('settings.mfa.turnOff', { defaultValue: 'Turn off' })}
            </Button>
          </div>
        ) : pending ? (
          <form onSubmit={finish} className="flex flex-col gap-4">
            <p className="text-sm">
              {t('settings.mfa.scan', {
                defaultValue:
                  'Scan this code with your authenticator app, then enter the 6-digit code it shows.',
              })}
            </p>
            <img
              src={pending.qrCode}
              alt={t('settings.mfa.qrAlt', { defaultValue: 'QR code for your authenticator app' })}
              className="size-44 rounded-element bg-logo-plate p-2"
            />
            <p className="text-xs text-muted-foreground">
              {t('settings.mfa.manual', { defaultValue: 'Or enter this key by hand:' })}{' '}
              <code className="break-all font-mono">{pending.secret}</code>
            </p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mfa-enroll-code">
                {t('settings.mfa.codeLabel', { defaultValue: 'Code' })}
              </Label>
              <Input
                id="mfa-enroll-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="max-w-40"
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={code.length !== 6} loading={confirm.isPending}>
                {t('settings.mfa.confirm', { defaultValue: 'Turn on' })}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setPending(null)}>
                {t('common.cancel', 'Cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <Button
            className="self-start"
            onClick={start}
            loading={enroll.isPending}
            disabled={factors.isLoading}
          >
            {t('settings.mfa.setUp', { defaultValue: 'Set up an authenticator app' })}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
