import { Suspense, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Lock, QrCode, ShieldAlert, ShieldCheck, Unlock } from '@/components/icons';
import {
  acknowledgeChange,
  canEncrypt,
  deviceKeys,
  getPins,
  isEncrypted,
  onTrustChange,
  setVerified,
} from '@/lib/e2ee/session';
import { safetyNumber } from '@/lib/e2ee/crypto';
import { safetyQrPayload } from '@/lib/e2ee/safetyQr';
import { lazyRetry } from '@/utils/lazyRetry';

const SafetyCodeScanner = lazyRetry(() =>
  import('./SafetyCodeScanner').then((m) => ({ default: m.SafetyCodeScanner })),
);

/** The safety number as a QR code, drawn in the browser (no network). */
function SafetyQr({ number, label }: { number: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import('qrcode')
      .then((m) => m.default.toDataURL(safetyQrPayload(number), { margin: 1, width: 192 }))
      .then((url) => !cancelled && setSrc(url))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [number]);
  if (!src) return null;
  // The QR is an artifact on a white field by design (scanners need contrast);
  // it does not take theme colours.
  return (
    <img
      src={src}
      alt={label}
      width={192}
      height={192}
      className="rounded-element bg-logo-plate p-2"
    />
  );
}

/** One contact's row: number, QR, scan, and the manual fallback. */
function PersonCode({
  me,
  person,
  number,
  verified,
}: {
  me: string;
  person: Person;
  number: string | null | undefined;
  verified: boolean;
}) {
  const { t } = useTranslation();
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<'match' | 'mismatch' | null>(null);
  const onResult = useCallback(
    (r: 'match' | 'mismatch') => {
      setScanning(false);
      setResult(r);
      if (r === 'match') setVerified(me, person.userId, true);
    },
    [me, person.userId],
  );
  const onCancel = useCallback(() => setScanning(false), []);

  return (
    <li className="space-y-2">
      <p className="flex items-center gap-2 font-medium">
        {person.name}
        {verified && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck size={14} aria-hidden />
            {t('chat.e2ee.verified', 'Verified')}
          </span>
        )}
      </p>
      {number === null ? (
        <p className="text-sm">
          {t('chat.e2ee.noKey', {
            defaultValue:
              'No security code yet: they have not opened Queer Guide since encryption started.',
          })}
        </p>
      ) : number === undefined ? (
        <p className="font-mono text-sm">…</p>
      ) : (
        <>
          <p className="font-mono text-sm tabular-nums tracking-wide break-words">{number}</p>
          {scanning ? (
            <Suspense fallback={null}>
              <SafetyCodeScanner expected={number} onResult={onResult} onCancel={onCancel} />
            </Suspense>
          ) : (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">
                {t('chat.e2ee.showQr', { defaultValue: 'Show my code to scan' })}
              </summary>
              <div className="pt-2">
                <SafetyQr
                  number={number}
                  label={t('chat.e2ee.qrAlt', {
                    defaultValue: 'Security code with {{name}} as a QR code',
                    name: person.name,
                  })}
                />
              </div>
            </details>
          )}
          {result === 'match' && (
            <p role="status" className="text-sm font-medium">
              {t('chat.e2ee.scanMatch', {
                defaultValue: 'The codes match. {{name}} is marked as verified.',
                name: person.name,
              })}
            </p>
          )}
          {result === 'mismatch' && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t('chat.e2ee.scanMismatch', {
                defaultValue:
                  'The codes do not match. One of you may have a new device, or someone may be between you. Do not mark them verified; check again in person.',
              })}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!scanning && (
              <Button size="sm" variant="outline" onClick={() => setScanning(true)}>
                <QrCode size={14} aria-hidden className="me-1.5" />
                {t('chat.e2ee.scan', { defaultValue: 'Scan their code' })}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setVerified(me, person.userId, !verified)}
            >
              {verified
                ? t('chat.e2ee.unverify', { defaultValue: 'Verified. Clear' })
                : t('chat.e2ee.markVerified', { defaultValue: 'Mark as verified' })}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

/** How long the security-code banner stays up before hiding itself. */
const BANNER_MS = 6000;

interface Person {
  userId: string;
  name: string;
}

interface Props {
  me: string;
  conversationId: string;
  others: Person[];
  /**
   * Where the "security code changed" banner goes. The banner used to be
   * absolutely positioned under the header, which put it on top of the first
   * messages: the header's backdrop-filter makes it a stacking context, so the
   * message list painted over the banner and both were unreadable. Rendering
   * it into a slot in the chat's normal flow pushes the messages down instead.
   * Without a slot it renders in place.
   */
  bannerContainer?: HTMLElement | null;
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
export function EncryptionStatus({ me, conversationId, others, bannerContainer }: Props) {
  const { t } = useTranslation();
  const pins = usePins(me);
  // null until known: no icon flashes before the first check resolves.
  const [encrypted, setEncrypted] = useState<boolean | null>(null);
  const [keyless, setKeyless] = useState(false);
  const [open, setOpen] = useState(false);
  const [numbers, setNumbers] = useState<Record<string, string | null>>({});
  const otherIds = others.map((o) => o.userId).join(',');
  // Which banner (by the set of changed codes) has already timed out, and
  // whether the pointer or keyboard focus is holding it open.
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  // Held per banner, so a banner that vanished under the pointer (dismissed,
  // or verified in the dialog) cannot leave the next one stuck open.
  const [heldKey, setHeldKey] = useState<string | null>(null);
  const liveKey = (() => {
    if (!encrypted) return null;
    const ids = others.filter((o) => pins[o.userId]?.changed).map((o) => o.userId);
    const own = pins[me]?.changed;
    return ids.length || own ? `${own ? 'me|' : ''}${ids.join(',')}` : null;
  })();
  const held = liveKey !== null && heldKey === liveKey;

  useEffect(() => {
    let cancelled = false;
    isEncrypted(me, conversationId)
      .then(async (v) => {
        if (cancelled) return;
        setEncrypted(v);
        if (!v) {
          const ok = await canEncrypt(me);
          if (!cancelled) setKeyless(!ok);
        }
      })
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

  useEffect(() => {
    if (!liveKey || held || hiddenKey === liveKey) return;
    const id = window.setTimeout(() => setHiddenKey(liveKey), BANNER_MS);
    return () => window.clearTimeout(id);
  }, [liveKey, held, hiddenKey]);

  if (encrypted === null) return null;

  // Not encrypted: say so. A missing icon used to be the only signal, which
  // looks the same as "still loading" and the same as nothing at all.
  if (!encrypted) {
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-element p-0"
          style={{ height: 36, width: 36 }}
          onClick={() => setOpen(true)}
          aria-label={t('chat.e2ee.plainButton', {
            defaultValue: 'Not end-to-end encrypted. Learn more',
          })}
          title={t('chat.e2ee.plainTitle', { defaultValue: 'Not end-to-end encrypted' })}
        >
          <Unlock size={16} />
        </Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-md">
            <DialogTitle>
              {t('chat.e2ee.plainTitle', { defaultValue: 'Not end-to-end encrypted' })}
            </DialogTitle>
            <DialogDescription>
              {keyless
                ? t('chat.e2ee.plainKeyless', {
                    defaultValue:
                      'This browser cannot store a message key, so messages you send from here are not end-to-end encrypted. Private-browsing windows often block it. Use a normal window or another device for anything sensitive.',
                  })
                : t('chat.e2ee.plainPending', {
                    defaultValue:
                      'Encryption starts once this chat has a key, usually within moments of opening it. Until then, Queer Guide can read messages sent here.',
                  })}
            </DialogDescription>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const changed = others.filter((o) => pins[o.userId]?.changed);
  const ownChanged = pins[me]?.changed;
  const allVerified = others.length > 0 && others.every((o) => pins[o.userId]?.verified);
  const Icon = changed.length || ownChanged ? ShieldAlert : allVerified ? ShieldCheck : Lock;

  // The banner shows for a few seconds and then hides itself. Hiding is NOT
  // acknowledging: the header shield stays in its alert state until the
  // change is verified or dismissed, and the banner returns the next time the
  // chat opens (or at once if another code changes). Hover or keyboard focus
  // holds it open so nobody loses it mid-read.
  const banner =
    liveKey && hiddenKey !== liveKey ? (
      <div
        role="status"
        onMouseEnter={() => setHeldKey(liveKey)}
        onMouseLeave={() => setHeldKey(null)}
        onFocus={() => setHeldKey(liveKey)}
        onBlur={() => setHeldKey(null)}
        className="mx-2 mt-1 flex items-center gap-2 rounded-element bg-card ps-3 text-13 shadow-soft"
      >
        <ShieldAlert size={14} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1 line-clamp-2">
          {ownChanged
            ? t('chat.e2ee.ownChangedShort', {
                defaultValue: 'New device added to your account. Not you? Change your password.',
              })
            : t('chat.e2ee.changedShort', {
                defaultValue: "{{name}}'s security code changed.",
                name: changed.map((c) => c.name).join(', '),
              })}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 px-2 font-medium underline underline-offset-2"
          onClick={() => setOpen(true)}
        >
          {t('chat.e2ee.verify', { defaultValue: 'Verify' })}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 px-2 text-muted-foreground"
          onClick={() => {
            changed.forEach((c) => acknowledgeChange(me, c.userId));
            if (ownChanged) acknowledgeChange(me, me);
          }}
        >
          {t('chat.e2ee.dismiss', { defaultValue: 'Dismiss' })}
        </Button>
      </div>
    ) : null;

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

      {banner && (bannerContainer ? createPortal(banner, bannerContainer) : banner)}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>
            {t('chat.e2ee.dialogTitle', { defaultValue: 'End-to-end encrypted' })}
          </DialogTitle>
          <DialogDescription>
            {t('chat.e2ee.dialogBody', {
              defaultValue:
                'Only the people in this conversation can read its messages and photos. Queer Guide cannot. To check that nobody is in between, scan each other’s code in person, or compare the numbers on a call.',
            })}
          </DialogDescription>
          <ul className="space-y-6">
            {others.map((o) => (
              <PersonCode
                key={o.userId}
                me={me}
                person={o}
                number={numbers[o.userId]}
                verified={!!pins[o.userId]?.verified}
              />
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
