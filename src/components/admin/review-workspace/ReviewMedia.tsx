import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

export function ReviewThumb({
  src,
  name,
  size = 'sm',
  className,
}: {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (src && src !== failedSrc) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        className={cn(
          'h-auto w-auto shrink-0 rounded-element',
          size === 'md' ? 'max-h-14 max-w-14' : 'max-h-8 max-w-8',
          className,
        )}
        onError={() => setFailedSrc(src)}
      />
    );
  }
  const box = size === 'md' ? 'size-14' : 'size-8';
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-element bg-muted text-xs font-semibold text-muted-foreground',
        box,
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/**
 * Evidence image: a natural-size thumbnail labelled with its source; click opens it full size.
 * Replaces the tall grey letterboxed previews whose height varied with the file.
 */
export function ReviewImage({ src, label }: { src: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const host = src.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] ?? '';
  if (broken) {
    return (
      <p className="text-sm text-muted-foreground">
        Image could not be loaded{host ? ` from ${host}` : ''}.
      </p>
    );
  }
  return (
    <figure className="w-full max-w-40 space-y-1">
      <button
        type="button"
        className="block w-full overflow-hidden rounded-element"
        title="Open full size"
        onClick={() => setOpen(true)}
      >
        <img
          src={src}
          alt={label}
          loading="lazy"
          className="h-auto max-h-64 w-full object-contain"
          onError={() => setBroken(true)}
        />
      </button>
      {host && <figcaption className="truncate text-xs text-muted-foreground">{host}</figcaption>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogTitle className="text-sm">{label}</DialogTitle>
          <img src={src} alt={label} className="max-h-[75dvh] w-full object-contain" />
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm underline underline-offset-4"
          >
            Open original{host ? ` on ${host}` : ''}
          </a>
        </DialogContent>
      </Dialog>
    </figure>
  );
}
