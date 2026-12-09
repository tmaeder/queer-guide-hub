import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useToast } from '@/hooks/use-toast';
import { useBackupKey, WrongPassphraseError } from '@/hooks/useBackupKey';
import { generatePassphrase, MIN_PASSPHRASE_LENGTH } from '@/lib/e2ee/backupKey';
import { prfMaybeSupported } from '@/lib/e2ee/passkeyPrf';
import { BackupKeyUnlock } from './BackupKeyUnlock';

/**
 * Settings → Security: the backup key. It end-to-end encrypts personal
 * documents (passport, ID) and is what a new device needs to open them.
 * Queer Guide stores it only locked by the member's passphrase or passkey.
 */
export function BackupKeySettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { status, setup, addPasskey } = useBackupKey();
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [generated, setGenerated] = useState(false);
  const [withPasskey, setWithPasskey] = useState(prfMaybeSupported());
  const [addingPasskey, setAddingPasskey] = useState(false);
  const [addPassphrase, setAddPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);

  const s = status.data;
  const tooShort = passphrase.normalize('NFKC').length < MIN_PASSPHRASE_LENGTH;
  const mismatch = !generated && confirm !== passphrase;

  const doSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const r = await setup.mutateAsync({ passphrase, withPasskey });
      setPassphrase('');
      setConfirm('');
      toast({
        title: t('security.backupKey.setUpDone', { defaultValue: 'Backup key set up.' }),
        description:
          withPasskey && !r.passkeyAdded
            ? t('security.backupKey.passkeySkipped', {
                defaultValue:
                  'Your passkey could not be added here, so the passphrase is the only way to unlock it on a new device.',
              })
            : undefined,
      });
    } catch {
      setError(
        t('security.backupKey.setUpFailed', { defaultValue: 'Could not set it up. Try again.' }),
      );
    }
  };

  const doAddPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const ok = await addPasskey.mutateAsync(addPassphrase);
      setAddPassphrase('');
      setAddingPasskey(false);
      toast({
        title: ok
          ? t('security.backupKey.passkeyAdded', { defaultValue: 'Passkey added.' })
          : t('security.backupKey.passkeyUnsupported', {
              defaultValue:
                'This passkey or browser cannot unlock backups. Your passphrase still works.',
            }),
      });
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
    <Card>
      <CardHeader>
        <CardTitle icon={KeyRound}>
          {t('security.backupKey.title', { defaultValue: 'Backup key' })}
          {s && s.state !== 'none' && (
            <Badge variant={s.state === 'unlocked' ? 'secondary' : 'outline'} className="ms-2">
              {s.state === 'unlocked'
                ? t('security.backupKey.unlockedBadge', { defaultValue: 'Unlocked here' })
                : t('security.backupKey.lockedBadge', { defaultValue: 'Locked here' })}
            </Badge>
          )}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('security.backupKey.body', {
            defaultValue:
              'Encrypts your personal documents (passport, ID) in your browser, so only you can open them; Queer Guide cannot. A new device needs your passkey or passphrase to open them. If you lose both, the documents cannot be recovered, by you or by us.',
          })}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status.isLoading || !s ? (
          <TrackLoader label={t('security.backupKey.loading', { defaultValue: 'Loading' })} />
        ) : s.state === 'none' ? (
          <form onSubmit={doSetup} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="backup-key-passphrase">
                {t('security.backupKey.choose', { defaultValue: 'Choose a passphrase' })}
              </Label>
              <Input
                id="backup-key-passphrase"
                type={generated ? 'text' : 'password'}
                autoComplete="new-password"
                value={passphrase}
                readOnly={generated}
                onChange={(e) => setPassphrase(e.target.value)}
                className={generated ? 'font-mono' : undefined}
              />
              <p className="text-xs text-muted-foreground">
                {generated
                  ? t('security.backupKey.generatedHelp', {
                      defaultValue:
                        'Save this somewhere safe that is not this device, such as a password manager. It is shown only now.',
                    })
                  : t('security.backupKey.chooseHelp', {
                      defaultValue:
                        'At least {{min}} characters. Not your account password: we never see this one.',
                      min: MIN_PASSPHRASE_LENGTH,
                    })}
              </p>
            </div>
            {!generated && (
              <div className="flex flex-col gap-1">
                <Label htmlFor="backup-key-confirm">
                  {t('security.backupKey.confirm', { defaultValue: 'Type it again' })}
                </Label>
                <Input
                  id="backup-key-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
            )}
            <Button
              type="button"
              variant="link"
              className="self-start px-0"
              onClick={() => {
                if (generated) {
                  setGenerated(false);
                  setPassphrase('');
                } else {
                  setGenerated(true);
                  setPassphrase(generatePassphrase());
                }
                setConfirm('');
              }}
            >
              {generated
                ? t('security.backupKey.chooseOwn', { defaultValue: 'Choose my own instead' })
                : t('security.backupKey.generate', { defaultValue: 'Generate one for me' })}
            </Button>
            {prfMaybeSupported() && (
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="backup-key-with-passkey"
                  checked={withPasskey}
                  onCheckedChange={(v) => setWithPasskey(v === true)}
                />
                <Label htmlFor="backup-key-with-passkey" className="text-sm leading-snug">
                  {t('security.backupKey.withPasskey', {
                    defaultValue:
                      'Also unlock with a passkey, so a new device needs only your face, fingerprint or PIN',
                  })}
                </Label>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              type="submit"
              className="self-start"
              disabled={tooShort || mismatch}
              loading={setup.isPending}
            >
              {t('security.backupKey.setUp', { defaultValue: 'Set up backup key' })}
            </Button>
          </form>
        ) : s.state === 'locked' ? (
          <>
            <p className="text-sm">
              {t('security.backupKey.lockedHere', {
                defaultValue: 'Unlock it on this device to open or add encrypted documents.',
              })}
            </p>
            <BackupKeyUnlock />
          </>
        ) : (
          <>
            <p className="text-sm">
              {s.passkeyWraps.length
                ? t('security.backupKey.unlockedWithPasskeys', {
                    defaultValue:
                      'Unlocked on this device. On a new device, unlock it with one of your {{count}} passkey(s) or your passphrase.',
                    count: s.passkeyWraps.length,
                  })
                : t('security.backupKey.unlockedPassphraseOnly', {
                    defaultValue:
                      'Unlocked on this device. On a new device, unlock it with your passphrase.',
                  })}
            </p>
            {prfMaybeSupported() &&
              (addingPasskey ? (
                <form
                  onSubmit={doAddPasskey}
                  className="flex flex-col gap-2 sm:flex-row sm:items-end"
                >
                  <div className="flex flex-1 flex-col gap-1">
                    <Label htmlFor="backup-key-add-passkey">
                      {t('security.backupKey.passphrase', { defaultValue: 'Backup passphrase' })}
                    </Label>
                    <Input
                      id="backup-key-add-passkey"
                      type="password"
                      autoComplete="current-password"
                      value={addPassphrase}
                      onChange={(e) => setAddPassphrase(e.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={!addPassphrase} loading={addPasskey.isPending}>
                    {t('security.backupKey.addPasskey', { defaultValue: 'Add a passkey' })}
                  </Button>
                </form>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() => setAddingPasskey(true)}
                >
                  {t('security.backupKey.addPasskey', { defaultValue: 'Add a passkey' })}
                </Button>
              ))}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
