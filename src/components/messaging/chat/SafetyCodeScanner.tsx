import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { compareSafetyQr, type SafetyScanResult } from '@/lib/e2ee/safetyQr';

interface Props {
  /** The safety number this browser computed for the contact. */
  expected: string;
  onResult: (result: Exclude<SafetyScanResult, 'invalid'>) => void;
  onCancel: () => void;
}

/**
 * Camera scanner for the other person's safety-number QR code. Frames are
 * decoded in the browser with jsQR; nothing is uploaded. A code that is not
 * one of ours is ignored and scanning continues.
 */
export function SafetyCodeScanner({ expected, onResult, onCancel }: Props) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let done = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    void (async () => {
      try {
        const [{ default: jsQR }, media] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }),
        ]);
        stream = media;
        if (done || !video.current || !ctx) return;
        video.current.srcObject = media;
        await video.current.play();
        const tick = () => {
          const v = video.current;
          if (done || !v) return;
          if (v.readyState >= 2 && v.videoWidth) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height);
            if (code) {
              const r = compareSafetyQr(code.data, expected);
              if (r !== 'invalid') {
                done = true;
                onResult(r);
                return;
              }
            }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        if (!done) setError(true);
      }
    })();

    return () => {
      done = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [expected, onResult]);

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm">
          {t('chat.e2ee.scanUnavailable', {
            defaultValue: 'The camera is not available. Compare the numbers instead.',
          })}
        </p>
      ) : (
        <video
          ref={video}
          muted
          playsInline
          className="aspect-square w-full rounded-element bg-muted object-cover"
          aria-label={t('chat.e2ee.scanVideo', { defaultValue: 'Camera view for scanning' })}
        />
      )}
      <Button size="sm" variant="ghost" className="self-start" onClick={onCancel}>
        {t('common.cancel', 'Cancel')}
      </Button>
    </div>
  );
}
