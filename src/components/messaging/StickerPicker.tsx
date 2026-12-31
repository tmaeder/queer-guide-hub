import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { STICKER_PACKS, stickerCode } from '@/lib/chatStickers';

interface StickerPickerProps {
  onSelect: (content: string) => void;
  trigger: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
}

/** queer.guide sticker packs — sends one image sticker per tap. */
export function StickerPicker({
  onSelect,
  trigger,
  side = 'top',
  align = 'end',
}: StickerPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [packId, setPackId] = useState(STICKER_PACKS[0].id);
  const pack = STICKER_PACKS.find((p) => p.id === packId) ?? STICKER_PACKS[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side={side} align={align} className="w-[320px] p-2">
        <p className="mb-2 px-1 text-sm font-medium">
          {t('chat.stickers.title', { defaultValue: 'Stickers' })}
        </p>
        <div
          role="tablist"
          aria-label={t('chat.stickers.packs', { defaultValue: 'Sticker packs' })}
          className="mb-2 flex gap-1 overflow-x-auto pb-1"
        >
          {STICKER_PACKS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === pack.id}
              title={p.label}
              aria-label={p.label}
              onClick={() => setPackId(p.id)}
              className={`shrink-0 rounded-element p-1 transition-colors hover:bg-muted ${p.id === pack.id ? 'bg-muted' : ''}`}
            >
              <img
                src={`/stickers/${p.id}/${p.stickers[0].id}.webp`}
                alt=""
                className="h-8 w-8"
                loading="lazy"
              />
            </button>
          ))}
        </div>
        <p className="mb-1 px-1 text-xs text-muted-foreground">{pack.label}</p>
        <div role="tabpanel" className="grid max-h-64 grid-cols-4 gap-1 overflow-y-auto">
          {pack.stickers.map((s) => (
            <button
              key={s.id}
              type="button"
              title={s.label}
              aria-label={s.label}
              onClick={() => {
                onSelect(stickerCode(pack.id, s.id));
                setOpen(false);
              }}
              className="flex aspect-square items-center justify-center rounded-element p-1 transition-colors hover:bg-muted"
            >
              <img
                src={`/stickers/${pack.id}/${s.id}.webp`}
                alt=""
                loading="lazy"
                className="h-full w-full"
              />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
