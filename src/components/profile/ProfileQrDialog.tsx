import { useState } from 'react';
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
import { DEFAULT_QR_STYLE, generateQr, qrStyleError, type QrStyle } from '@/lib/redirects/qr';

const storageKey = (userId: string) => `qg:profile-qr-style:${userId}`;

/** Saved per browser: the look of a personal QR code is a convenience, not account data. */
function loadStyle(userId: string): QrStyle {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) {
      const saved = { ...DEFAULT_QR_STYLE, ...(JSON.parse(raw) as Partial<QrStyle>) };
      if (!qrStyleError(saved)) return saved;
    }
  } catch {
    // unavailable or corrupt storage: fall back to the standard look
  }
  return DEFAULT_QR_STYLE;
}

function saveStyle(userId: string, style: QrStyle) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(style));
  } catch {
    // a logo over the storage quota just isn't remembered
  }
}

function profileQrUrl(userId: string, origin = window.location.origin) {
  return `${origin}/user/${userId}`;
}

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
  const [style, setStyleState] = useState<QrStyle>(() => loadStyle(userId));
  const [customising, setCustomising] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const url = profileQrUrl(userId);
  const error = qrStyleError(style);
  const setStyle: typeof setStyleState = (value) =>
    setStyleState((previous) => {
      const next = typeof value === 'function' ? value(previous) : value;
      if (!qrStyleError(next)) saveStyle(userId, next);
      return next;
    });

  const qr = useQuery({
    queryKey: ['profile-qr', url, style],
    queryFn: ({ signal }) => generateQr(url, style, signal),
    enabled: open && !error && !logoBusy,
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
              'Let someone scan this to open your profile. They need to be signed in to see it.',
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
            <Button variant="ghost" onClick={() => setCustomising((value) => !value)}>
              {customising
                ? t('profile.qr.hideStyle', 'Hide style options')
                : t('profile.qr.customise', 'Customise')}
            </Button>
          </div>
        </div>
        {customising && (
          <div className="space-y-4 border-t border-border pt-4">
            <QrStyleFields style={style} setStyle={setStyle} onBusy={setLogoBusy} />
            <Button variant="ghost" size="sm" onClick={() => setStyle(DEFAULT_QR_STYLE)}>
              {t('profile.qr.reset', 'Reset to standard')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
