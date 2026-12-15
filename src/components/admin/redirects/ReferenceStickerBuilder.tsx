import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { FlagSwatch } from '@/components/tags/FlagSwatch';
import { HankyPocket, type PocketSide } from '@/components/tags/HankyPocket';
import { useReferenceTaxonomyState } from '@/hooks/useReferenceTaxonomy';
import { PRIDE_FLAGS, HANKY_CODE } from '@/lib/flags';
import {
  buildReferenceStickerDocument,
  flagSticker,
  hankySticker,
} from '@/lib/redirects/referenceStickers';
import { printFlyerDocument } from '@/lib/redirects/flyerPrint';
import { getCspNonce } from '@/lib/cspNonce';

export function ReferenceStickerBuilder({
  collection,
  onClose,
}: {
  collection: 'flags' | 'hanky';
  onClose: () => void;
}) {
  const taxonomy = useReferenceTaxonomyState(collection === 'flags' ? 'pride_flag' : 'hanky_code');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [side, setSide] = useState<PocketSide>('both');
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const items = collection === 'flags' ? PRIDE_FLAGS : HANKY_CODE;
  const selected = items.filter((item) => !excluded.has(item.id));
  const toggle = (id: string) =>
    setExcluded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const print = async (output: 'single' | 'sheet') => {
    setError('');
    setPrinting(true);
    try {
      const stickers =
        collection === 'flags'
          ? PRIDE_FLAGS.filter((item) => !excluded.has(item.id)).map(flagSticker)
          : HANKY_CODE.filter((item) => !excluded.has(item.id)).map((item) =>
              hankySticker(item, side),
            );
      await printFlyerDocument(
        buildReferenceStickerDocument({
          stickers,
          output,
          origin: window.location.origin,
          nonce: getCspNonce(),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not print stickers.');
    } finally {
      setPrinting(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !printing) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {collection === 'flags' ? 'Flag stickers' : 'Hanky code stickers'}
          </DialogTitle>
          <DialogDescription>
            Every sticker includes queer.guide. Select individual designs or print the full catalog.
          </DialogDescription>
        </DialogHeader>
        {taxonomy.loading ? (
          <p role="status">Loading complete sticker catalog…</p>
        ) : taxonomy.error ? (
          <div role="alert">
            <p>Could not load complete catalog.</p>
            <Button variant="outline" onClick={taxonomy.retry}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setExcluded(new Set())}>
                Select all ({items.length})
              </Button>
              <Button
                variant="outline"
                onClick={() => setExcluded(new Set(items.map((item) => item.id)))}
              >
                Clear selection
              </Button>
              <span className="text-sm tabular-nums">{selected.length} selected</span>
            </div>
            {collection === 'hanky' && (
              <div className="space-y-2">
                <Label htmlFor="hanky-print-side">Pocket convention</Label>
                <select
                  id="hanky-print-side"
                  value={side ?? 'both'}
                  onChange={(e) => setSide(e.target.value as PocketSide)}
                  className="w-full rounded-element border bg-background p-2 text-sm"
                >
                  <option value="both">Reference · left and right</option>
                  <option value="left">Left pocket · giving</option>
                  <option value="right">Right pocket · receiving</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  Historical reference. Meanings vary by place and time; a code does not establish
                  consent.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((item) => (
                <label
                  key={item.id}
                  className="cursor-pointer rounded-element border border-border-hairline p-4"
                >
                  <input
                    type="checkbox"
                    checked={!excluded.has(item.id)}
                    onChange={() => toggle(item.id)}
                    className="mb-2"
                  />
                  {'stripes' in item ? (
                    <FlagSwatch flag={item} decorative />
                  ) : (
                    <HankyPocket color={item.hex} side={side} size={72} />
                  )}
                  <span className="mt-2 block text-sm font-semibold">
                    {'nameEn' in item ? item.nameEn : item.colorEn}
                  </span>
                  {'meaningEn' in item && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {item.meaningEn}
                    </span>
                  )}
                  <span className="mt-2 block font-display text-sm">queer.guide</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!selected.length || printing} onClick={() => void print('single')}>
                Print selected · FLYERALARM
              </Button>
              <Button
                variant="outline"
                disabled={!selected.length || printing}
                onClick={() => void print('sheet')}
              >
                Print selected · A4 sheets
              </Button>
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          50 × 50 mm square stickers, 52 × 52 mm file with 1 mm bleed. Text stays 4 mm inside trim.
          Print one design per page for FLYERALARM; split PDF pages into separate files when
          ordering different designs. A4 sheets fit 15 stickers for home printing.
        </p>
        <p className="text-xs text-muted-foreground">
          Save as PDF at 100% scale, no margins or headers, background graphics on. Browser PDFs use
          RGB: convert to CMYK, ISO Coated v2, and export PDF/X-4 with embedded fonts before upload.
        </p>
        <a
          href="https://www.flyeralarm.com/sheets/de/aufkleber_qxs_mass.pdf"
          target="_blank"
          rel="noreferrer"
          className="text-sm underline"
        >
          FLYERALARM square sticker data sheet
        </a>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
