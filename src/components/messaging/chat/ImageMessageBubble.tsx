import { useAuth } from '@/hooks/useAuth';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useChatImageSrc, type ChatImageAttachment } from '@/components/messaging/chat/chatImage';

interface Props {
  image: ChatImageAttachment;
  caption?: string;
  isOwn: boolean;
  sending?: boolean;
  highlighted?: boolean;
}

/**
 * Renders a photo message: a rounded, click-to-zoom thumbnail (aspect-ratio
 * boxed via intrinsic width/height to avoid layout shift) with an optional
 * caption underneath.
 */
export const ImageMessageBubble = ({ image, caption, isOwn, sending, highlighted }: Props) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const src = useChatImageSrc(image);
  const hasCaption = !!caption?.trim();

  const [backgrounded, setBackgrounded] = useState(() => document.visibilityState !== 'visible');
  useEffect(() => {
    const onVisibility = () => setBackgrounded(document.visibilityState !== 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  if (!src) {
    return (
      <div
        className="min-h-32 rounded-container bg-muted"
        aria-label={t('chat.image.loading', { defaultValue: 'Authorizing photo' })}
      />
    );
  }

  return (
    <div
      className="overflow-hidden"
      style={{
        borderRadius: 'var(--radius-container)',
        opacity: sending ? 0.6 : 1,
        ...(highlighted ? { boxShadow: '0 0 0 2px hsl(var(--foreground))' } : {}),
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="relative block w-full"
        aria-label={t('chat.image.view', { defaultValue: 'View photo' })}
      >
        <img
          src={src}
          width={image.width}
          height={image.height}
          loading="lazy"
          alt={caption?.trim() || t('chat.image.alt', { defaultValue: 'Photo' })}
          className="block h-auto w-full max-w-full object-contain"
          draggable={false}
          style={{
            maxHeight: 360,
            aspectRatio:
              image.width && image.height ? `${image.width} / ${image.height}` : undefined,
            filter: backgrounded ? 'blur(20px)' : undefined,
          }}
        />
        {user?.id && (
          <span className="pointer-events-none absolute bottom-2 right-2 rounded-badge bg-background/80 px-2 py-1 text-3xs text-foreground">
            {user.id.slice(0, 8)}
          </span>
        )}
      </button>

      {hasCaption && (
        <p
          className="whitespace-pre-wrap break-words px-4 py-2 text-sm"
          style={
            isOwn
              ? { backgroundColor: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))' }
              : { backgroundColor: 'hsl(var(--muted))' }
          }
        >
          {caption}
        </p>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl border-none bg-transparent p-0 shadow-none">
          <DialogTitle className="sr-only">
            {caption?.trim() || t('chat.image.alt', { defaultValue: 'Photo' })}
          </DialogTitle>
          <img
            src={src}
            alt={caption?.trim() || t('chat.image.alt', { defaultValue: 'Photo' })}
            className="mx-auto max-h-[85vh] w-auto max-w-full rounded-container object-contain transition-[filter]"
            style={{ filter: backgrounded ? 'blur(20px)' : undefined }}
            draggable={false}
          />
          <p className="mt-2 rounded-element bg-background px-4 py-2 text-center text-xs text-muted-foreground">
            {t('chat.image.captureRisk', {
              defaultValue:
                'Browsers cannot prevent screenshots. Share sensitive media only with people you trust.',
            })}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
};
