import { useState, type Dispatch, type SetStateAction } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { QrStyleFields } from '@/components/admin/redirects/QrStyleFields';
import {
  DEFAULT_QR_STYLE,
  generateQr,
  qrStyleError,
  type QrRenderStyle as QrStyle,
} from '@/lib/redirects/qr';
import { M, ink, paper } from '@/components/transit/iconKit';

const storageKey = (userId: string) => `qg:profile-qr-style:${userId}`;

/**
 * Brand look: small ink station dots on paper, finders as station rings with a
 * pink track-colour centre,
 * a Q in the middle. One accent only: green and yellow centres
 * are too light to scan reliably (measured), and the brand allows one track
 * colour per context anyway.
 */
const QUEER_GUIDE_QR_STYLE: QrStyle = {
  dots: 'station',
  border: 'circle',
  center: 'circle',
  // Q keeps a profile link at version 6: one alignment ring instead of six.
  level: 'Q',
  // The brand palette, drift-tested against src/index.css.
  foreground: ink,
  background: paper,
  markerCenters: [M, M, M],
};

/** A "Q" in the display face (Anton) as a PNG data URL — the QR logo slot takes PNG/JPG only. */
async function brandMark() {
  await document.fonts.load('100px Anton');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable.');
  context.fillStyle = paper;
  context.fillRect(0, 0, 160, 160);
  context.fillStyle = ink;
  // Size from the glyph's measured bounds (tail included) so it fits, never clipped.
  context.font = '100px Anton';
  const probe = context.measureText('Q');
  const size =
    (100 * 136) / (probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent || 100);
  context.font = `${size}px Anton`;
  const glyph = context.measureText('Q');
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.fillText(
    'Q',
    80,
    80 + (glyph.actualBoundingBoxAscent - glyph.actualBoundingBoxDescent) / 2,
  );
  return canvas.toDataURL('image/png');
}

/** Saved per browser: the look of a personal QR code is a convenience, not account data. Null = brand look. */
function loadStyle(userId: string): QrStyle | null {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) {
      const saved = { ...DEFAULT_QR_STYLE, ...(JSON.parse(raw) as Partial<QrStyle>) };
      if (!qrStyleError(saved)) return saved;
    }
  } catch {
    // unavailable or corrupt storage: fall back to the brand look
  }
  return null;
}

function saveStyle(userId: string, style: QrStyle | null) {
  try {
    if (style) localStorage.setItem(storageKey(userId), JSON.stringify(style));
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // a logo over the storage quota just isn't remembered
  }
}

/** The @username URL when there is one (readable, survives a 90-day rename); else the id. */
function profileQrUrl(userId: string, username?: string | null, origin = window.location.origin) {
  return username ? `${origin}/u/${username}?qr=1` : `${origin}/user/${userId}?qr=1`;
}

/** Web NFC (Android Chrome): write the profile URL so a tap on the tag opens it. */
type NdefWriter = {
  write: (message: { records: { recordType: 'url'; data: string }[] }) => Promise<void>;
};
const nfcSupported = () => typeof window !== 'undefined' && 'NDEFReader' in window;

function download(href: string, name: string) {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function ProfileQrDialog({
  userId,
  username,
  open,
  onOpenChange,
}: {
  userId: string;
  username?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [custom, setCustom] = useState<QrStyle | null>(() => loadStyle(userId));
  const [customising, setCustomising] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [nfc, setNfc] = useState<'idle' | 'waiting' | 'done' | 'failed'>('idle');
  const writeNfc = async () => {
    setNfc('waiting');
    try {
      const Reader = (window as unknown as { NDEFReader: new () => NdefWriter }).NDEFReader;
      await new Reader().write({ records: [{ recordType: 'url', data: url }] });
      setNfc('done');
    } catch {
      setNfc('failed');
    }
  };
  const mark = useQuery({
    queryKey: ['qr-brand-mark'],
    queryFn: brandMark,
    enabled: open && !custom,
    staleTime: Infinity,
    retry: false,
  });
  // A failed mark still gives the brand look, just without the logo.
  const style = custom ?? { ...QUEER_GUIDE_QR_STYLE, logo: mark.data };
  const url = profileQrUrl(userId, username);
  const error = qrStyleError(style);
  const choose = (next: QrStyle | null) => {
    setCustom(next);
    if (!next || !qrStyleError(next)) saveStyle(userId, next);
  };
  const setStyle: Dispatch<SetStateAction<QrStyle>> = (value) =>
    choose(typeof value === 'function' ? value(style) : value);

  const qr = useQuery({
    queryKey: ['profile-qr', url, style],
    queryFn: ({ signal }) => generateQr(url, style, signal),
    enabled: open && !error && !logoBusy && (!!custom || !mark.isPending),
    staleTime: Infinity,
    gcTime: 60000,
    retry: false,
  });
  const fileName = `queer-guide-${username || 'profile'}-qr`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('profile.qr.title', 'Your profile QR code')}</DialogTitle>
          <DialogDescription>
            {t(
              'profile.qr.description',
              'Let someone scan this to open your profile. Without an account they see your public link page if you turned it on.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4">
          <div className="aspect-square w-full max-w-72 overflow-hidden rounded-element bg-muted">
            {qr.data && (
              <img
                src={qr.data.png}
                alt={t('profile.qr.alt', 'QR code linking to your profile')}
                className="size-full"
              />
            )}
          </div>
          {username && <p className="text-title font-bold">@{username}</p>}
          {!qr.data && !qr.isError && !error && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('profile.qr.generating', 'Generating…')}
            </p>
          )}
          {(error || qr.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {error ?? (qr.error as Error).message}
            </p>
          )}
          {nfc !== 'idle' && (
            <p role="status" className="text-sm text-muted-foreground">
              {nfc === 'waiting'
                ? t('profile.qr.nfcWaiting', 'Hold an NFC tag to the back of your phone.')
                : nfc === 'done'
                  ? t('profile.qr.nfcDone', 'Tag written. A tap now opens your profile.')
                  : t('profile.qr.nfcFailed', 'Could not write the tag. Try again.')}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              disabled={!qr.data}
              onClick={() => qr.data && download(qr.data.png, `${fileName}.png`)}
            >
              {t('profile.qr.downloadPng', 'Download PNG')}
            </Button>
            <Button
              variant="outline"
              disabled={!qr.data}
              onClick={() =>
                qr.data &&
                download(
                  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.data.svg),
                  `${fileName}.svg`,
                )
              }
            >
              {t('profile.qr.downloadSvg', 'Download SVG')}
            </Button>
            {nfcSupported() && (
              <Button variant="outline" disabled={nfc === 'waiting'} onClick={writeNfc}>
                {t('profile.qr.nfcWrite', 'Write to NFC tag')}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setCustomising((value) => !value)}>
              {customising
                ? t('profile.qr.hideStyle', 'Hide style options')
                : t('profile.qr.customise', 'Customise')}
            </Button>
          </div>
        </div>
        {customising && (
          <div className="space-y-4 border-t border-border pt-4">
            <QrStyleFields style={style} setStyle={setStyle} onBusy={setLogoBusy} stationDots />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => choose(null)}>
                {t('profile.qr.brandStyle', 'Queer Guide style')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => choose(DEFAULT_QR_STYLE)}>
                {t('profile.qr.plainStyle', 'Plain black and white')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
