import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Fingerprint } from '@/components/icons';
import { useBackupKey, WrongPassphraseError } from '@/hooks/useBackupKey';

/**
 * Unlock the backup key on this device: passkey first when one is set up,
 * passphrase always. Renders nothing once unlocked.
 */
export function BackupKeyUnlock({ onUnlocked }: { onUnlocked?: () => void }) {
  const { t } = useTranslation();
  const { status, unlockWithPassphrase, unlockWithPasskey } = useBackupKey();
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);

  const s = status.data;
  if (!s || s.state !== 'locked') return null;

  const viaPasskey = async () => {
    setError(null);
    const ok = await unlockWithPasskey.mutateAsync().catch(() => false);
    if (ok) onUnlocked?.();
    else
      setError(
        t('security.backupKey.passkeyFailed', {
          defaultValue: 'That passkey could not unlock it here. Use your passphrase instead.',
        }),
      );
  };

  const viaPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await unlockWithPassphrase.mutateAsync(passphrase);
      setPassphrase('');
      onUnlocked?.();
    } catch (err) {
      setError(
        err instanceof WrongPassphraseError
          ? t('security.backupKey.wrongPassphrase', {
              defaultValue: 'That passphrase does not match.',
            })
          : t('security.backupKey.unlockFailed', {
              defaultValue: 'Could not unlock right now. Try again.',
            }),
      );
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {s.passkeyWraps.length > 0 && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          loading={unlockWithPasskey.isPending}
          onClick={() => void viaPasskey()}
        >
          <Fingerprint size={16} aria-hidden className="me-1.5" />
          {t('security.backupKey.unlockPasskey', { defaultValue: 'Unlock with passkey' })}
        </Button>
      )}
      <form onSubmit={viaPassphrase} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor="backup-key-unlock">
            {t('security.backupKey.passphrase', { defaultValue: 'Backup passphrase' })}
          </Label>
          <Input
            id="backup-key-unlock"
            type="password"
            autoComplete="current-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? 'backup-key-unlock-error' : undefined}
          />
        </div>
        <Button type="submit" disabled={!passphrase} loading={unlockWithPassphrase.isPending}>
          {t('security.backupKey.unlock', { defaultValue: 'Unlock' })}
        </Button>
      </form>
      {error && (
        <p id="backup-key-unlock-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
