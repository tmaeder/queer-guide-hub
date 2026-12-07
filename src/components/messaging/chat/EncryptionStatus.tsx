import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Lock, ShieldAlert, ShieldCheck } from '@/components/icons';
import {
  acknowledgeChange,
  deviceKeys,
  getPins,
  isEncrypted,
  onTrustChange,
  setVerified,
} from '@/lib/e2ee/session';
import { safetyNumber } from '@/lib/e2ee/crypto';

interface Person {
  userId: string;
  name: string;
}

interface Props {
  me: string;
  conversationId: string;
  others: Person[];
}

function usePins(me: string) {
  const [pins, setPins] = useState(() => getPins(me));
  useEffect(() => onTrustChange(() => setPins(getPins(me))), [me]);
  return pins;
}

/**
 * Header lock + safety-number dialog + "security code changed" banner for an
 * end-to-end encrypted thread. Renders nothing until the thread has a key.
 */
export function EncryptionStatus({ me, conversationId, others }: Props) {
  const { t } = useTranslation();
  const pins = usePins(me);
  const [encrypted, setEncrypted] = useState(false);
  const [open, setOpen] = useState(false);
  const [numbers, setNumbers] = useState<Record<string, string | null>>({});
  const otherIds = others.map((o) => o.userId).join(',');

  useEffect(() => {
    let cancelled = false;
    isEncrypted(me, conversationId)
      .then((v) => !cancelled && setEncrypted(v))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // pins change after every key sync, which is when encryption may start
  }, [me, conversationId, pins]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      const ids = otherIds.split(',').filter(Boolean);
      const keys = await deviceKeys([me, ...ids]);
      const mine = { userId: me, keys: keys.get(me) ?? [] };
      const out: Record<string, string | null> = {};
      for (const id of ids) {
        const theirs = keys.get(id) ?? [];
        out[id] = theirs.length ? await safetyNumber(mine, { userId: id, keys: theirs }) : null;
      }
      if (!cancelled) setNumbers(out);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, me, otherIds]);

  if (!encrypted) return null;

  const changed = others.filter((o) => pins[o.userId]?.changed);
  const ownChanged = pins[me]?.changed;
  const allVerified = others.length > 0 && others.every((o) => pins[o.userId]?.verified);
  const Icon = changed.length || ownChanged ? ShieldAlert : allVerified ? ShieldCheck : Lock;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="rounded-element p-0"
        style={{ height: 36, width: 36 }}
        onClick={() => setOpen(true)}
        aria-label={t('chat.e2ee.button', {
          defaultValue: 'End-to-end encrypted. Verify security codes',
        })}
        title={t('chat.e2ee.title', { defaultValue: 'End-to-end encrypted' })}
      >
        <Icon size={16} />
      </Button>

      {(changed.length > 0 || ownChanged) && (
        <div
          role="status"
          className="absolute left-0 right-0 top-full z-10 flex flex-wrap items-center gap-2 border-b bg-background px-4 py-2 text-sm"
        >
          <ShieldAlert size={16} aria-hidden />
          <span className="flex-1">
            {ownChanged
              ? t('chat.e2ee.ownChanged', {
                  defaultValue:
                    'A new device was added to your account. If it was not you, change your password.',
                })
              : t('chat.e2ee.changed', {
                  defaultValue:
                    "{{name}}'s security code changed. This happens when they sign in on a new device.",
                  name: changed.map((c) => c.name).join(', '),
                })}
          </span>
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            {t('chat.e2ee.verify', { defaultValue: 'Verify' })}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              changed.forEach((c) => acknowledgeChange(me, c.userId));
              if (ownChanged) acknowledgeChange(me, me);
            }}
          >
            {t('chat.e2ee.dismiss', { defaultValue: 'Dismiss' })}
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>
            {t('chat.e2ee.dialogTitle', { defaultValue: 'End-to-end encrypted' })}
          </DialogTitle>
          <DialogDescription>
            {t('chat.e2ee.dialogBody', {
              defaultValue:
                'Only the people in this conversation can read its messages and photos. Queer Guide cannot. Compare the security code with each person in person or on a call; if the numbers match, nobody is in between.',
            })}
          </DialogDescription>
          <ul className="space-y-4">
            {others.map((o) => {
              const verified = !!pins[o.userId]?.verified;
              return (
                <li key={o.userId} className="space-y-2">
                  <p className="font-medium">{o.name}</p>
                  <p className="font-mono text-sm tabular-nums tracking-wide break-words">
                    {numbers[o.userId] === null
                      ? t('chat.e2ee.noKey', {
                          defaultValue:
                            'No security code yet: they have not opened Queer Guide since encryption started.',
                        })
                      : (numbers[o.userId] ?? '…')}
                  </p>
                  {numbers[o.userId] !== null && (
                    <Button
                      size="sm"
                      variant={verified ? 'ghost' : 'outline'}
                      onClick={() => setVerified(me, o.userId, !verified)}
                    >
                      {verified
                        ? t('chat.e2ee.unverify', { defaultValue: 'Verified. Clear' })
                        : t('chat.e2ee.markVerified', { defaultValue: 'Mark as verified' })}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
