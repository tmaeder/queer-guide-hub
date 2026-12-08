import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldCheck } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useTwoFactor, type Enrollment } from '@/hooks/useAccountSecurity';

/** Settings → Security: authenticator-app (TOTP) two-factor sign-in. */
export function TwoFactorSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { factors, enroll, confirm, remove } = useTwoFactor();
  const [pending, setPending] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');

  const verified = (factors.data ?? []).find((f) => f.status === 'verified');
  const fail = (e: unknown) =>
    toast({
      title: t('common.error', 'Error'),
      description: e instanceof Error ? e.message : String(e),
      variant: 'destructive',
    });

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
            <p className="text-xs text-muted-foreground">
              {t('settings.mfa.noBackup', {
                defaultValue:
                  'There are no backup codes. If you lose the app, contact us and we will remove two-factor sign-in after checking it is you.',
              })}
            </p>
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
