import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Search, X } from '@/components/icons';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { STICKER_PACKS, resolveSticker, stickerCode, type ChatSticker } from '@/lib/chatStickers';

interface StickerPickerProps {
  onSelect: (content: string) => void;
  trigger: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
}

const RECENT_KEY = 'qg.chat.recentStickers';
const RECENT_MAX = 16;
const COLS = 4;

type Item = ChatSticker & { pack: string; code: string };

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((c) => typeof c === 'string' && resolveSticker(c)) : [];
  } catch {
    return [];
  }
}

function writeRecent(codes: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(codes));
  } catch {
    // per-viewer convenience only
  }
}

const ALL: Item[] = STICKER_PACKS.flatMap((p) =>
  p.stickers.map((s) => ({ ...s, pack: p.id, code: stickerCode(p.id, s.id) })),
);
const BY_CODE = new Map(ALL.map((i) => [i.code, i]));
const src = (i: Item) => `/stickers/${i.pack}/${i.id}.webp`;

/** queer.guide sticker packs: search, recently used, one tab per pack. Sends one image sticker per tap. */
export function StickerPicker({
  onSelect,
  trigger,
  side = 'top',
  align = 'end',
}: StickerPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [tab, setTab] = useState<string>(() =>
    readRecent().length ? 'recent' : STICKER_PACKS[0].id,
  );
  const [query, setQuery] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const items: Item[] = useMemo(() => {
    if (q) {
      const packHit = new Set(
        STICKER_PACKS.filter((p) => p.label.toLowerCase().includes(q)).map((p) => p.id),
      );
      return ALL.filter((i) => packHit.has(i.pack) || i.label.toLowerCase().includes(q));
    }
    if (tab === 'recent') return recent.map((c) => BY_CODE.get(c)).filter((i): i is Item => !!i);
    return ALL.filter((i) => i.pack === tab);
  }, [q, tab, recent]);

  const send = (item: Item) => {
    const next = [item.code, ...recent.filter((c) => c !== item.code)].slice(0, RECENT_MAX);
    setRecent(next);
    writeRecent(next);
    onSelect(item.code);
    setOpen(false);
    setQuery('');
  };

  // Arrow keys move through the grid; Enter/Space sends (native button behaviour).
  const onGridKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    if (!step) return;
    const buttons = Array.from(gridRef.current?.querySelectorAll('button') ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, i + step))]?.focus();
  };

  const tabs = [
    ...(recent.length
      ? [{ id: 'recent', label: t('chat.stickers.recent', { defaultValue: 'Recent' }), icon: null }]
      : []),
    ...STICKER_PACKS.map((p) => ({
      id: p.id,
      label: p.label,
      icon: `/stickers/${p.id}/${p.stickers[0].id}.webp`,
    })),
  ];
  const heading = q
    ? t('chat.stickers.results', { defaultValue: 'Stickers: {{count}}', count: items.length })
    : (tabs.find((x) => x.id === tab)?.label ?? '');

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setQuery('');
          if (recent.length) setTab('recent');
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side={side} align={align} className="w-[min(360px,calc(100vw-2rem))] p-2">
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                gridRef.current?.querySelector('button')?.focus();
              }
            }}
            placeholder={t('chat.stickers.search', { defaultValue: 'Search stickers' })}
            aria-label={t('chat.stickers.search', { defaultValue: 'Search stickers' })}
            className="h-9 w-full rounded-element border border-input bg-background pl-8 pr-8 text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('chat.stickers.clear', { defaultValue: 'Clear search' })}
              className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-element text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {!q && (
          <div
            role="tablist"
            aria-label={t('chat.stickers.packs', { defaultValue: 'Sticker packs' })}
            className="mb-2 flex gap-1 overflow-x-auto pb-1"
          >
            {tabs.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === tab}
                onClick={() => setTab(p.id)}
                className={`flex shrink-0 items-center gap-1 rounded-element px-2 py-1 text-xs transition-colors hover:bg-muted ${p.id === tab ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
              >
                {p.icon ? (
                  <img src={p.icon} alt="" className="h-6 w-6" loading="lazy" />
                ) : (
                  <Clock className="h-4 w-4" />
                )}
                <span className="whitespace-nowrap">{p.label}</span>
              </button>
            ))}
          </div>
        )}

        <p className="mb-1 px-1 text-xs text-muted-foreground">{heading}</p>
        {items.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-muted-foreground">
            {t('chat.stickers.none', { defaultValue: 'No stickers match.' })}
          </p>
        ) : (
          <div
            ref={gridRef}
            role="tabpanel"
            className="grid max-h-72 grid-cols-4 gap-1 overflow-y-auto"
          >
            {items.map((s) => (
              <button
                key={s.code}
                type="button"
                title={s.label}
                aria-label={s.label}
                onClick={() => send(s)}
                onKeyDown={onGridKey}
                className="flex aspect-square items-center justify-center rounded-element p-1 transition-colors hover:bg-muted focus-visible:bg-muted"
              >
                <img src={src(s)} alt="" loading="lazy" className="h-full w-full" />
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
