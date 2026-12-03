import { useEffect, useRef, type ReactNode } from 'react';

/** Pack intrinsic card heights; retain ordinary document flow on phones and without JS. */
export function KnowledgeBento({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root || typeof ResizeObserver === 'undefined') return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    let frame = 0;
    let cards = new Set<HTMLElement>();
    const writtenStyles = new WeakMap<HTMLElement, string | null>();
    const clearCard = (card: HTMLElement) => {
      card.removeAttribute('data-bento-card');
      card.style.removeProperty('grid-row-end');
      card.style.removeProperty('min-height');
      writtenStyles.set(card, card.getAttribute('style'));
    };
    const collect = (parent: HTMLElement): HTMLElement[] =>
      Array.from(parent.children).flatMap((child) => {
        if (!(child instanceof HTMLElement)) return [];
        const display = getComputedStyle(child).display;
        if (display === 'none' || getComputedStyle(child).position === 'absolute') return [];
        return display === 'contents' ? collect(child) : [child];
      });
    const pack = () => {
      frame = 0;
      if (!desktop.matches) {
        delete root.dataset.packed;
        cards.forEach(clearCard);
        return;
      }
      root.dataset.packed = 'true';
      const next = new Set(collect(root));
      for (const card of cards) {
        if (!next.has(card)) {
          resize.unobserve(card);
          clearCard(card);
        }
      }
      for (const card of next) {
        card.dataset.bentoCard = '';
        card.style.removeProperty('min-height');
        if (!cards.has(card)) resize.observe(card);
      }
      cards = next;
      const gap = parseFloat(getComputedStyle(root).columnGap) || 0;
      // Read all heights before writing spans, avoiding a layout pass per card.
      const spans = Array.from(
        cards,
        (card) => [card, Math.ceil(card.getBoundingClientRect().height + gap)] as const,
      );
      for (const [card, span] of spans) {
        const value = `span ${Math.max(1, span)}`;
        if (card.style.gridRowEnd !== value) card.style.gridRowEnd = value;
      }
      const bounds = root.getBoundingClientRect();
      if (bounds.width > 0 && cards.size) {
        const boxes = Array.from(cards, (card) => ({ card, rect: card.getBoundingClientRect() }));
        const fullRows = boxes
          .filter(({ rect }) => rect.width >= bounds.width - 1)
          .sort((a, b) => a.rect.top - b.rect.top);
        const bottom = Math.max(...boxes.map(({ rect }) => rect.bottom));
        let start = bounds.top;
        // Justify short column endings up to the next full row, preserving the gutter.
        for (const boundary of [
          ...fullRows.map(({ rect }) => ({ top: rect.top, bottom: rect.bottom })),
          { top: bottom + gap, bottom },
        ]) {
          const candidates = boxes.filter(
            ({ rect }) =>
              rect.top >= start - 1 &&
              rect.bottom <= boundary.top - gap + 1 &&
              rect.width < bounds.width - 1,
          );
          const endings = new Set<(typeof boxes)[number]>();
          for (let column = 0; column < 3; column++) {
            const center = bounds.left + (bounds.width * (column + 0.5)) / 3;
            const last = candidates
              .filter(({ rect }) => rect.left < center && rect.right > center)
              .sort((a, b) => b.rect.bottom - a.rect.bottom)[0];
            if (last) endings.add(last);
          }
          for (const { card, rect } of endings) {
            const height = Math.round(boundary.top - gap - rect.top);
            if (height > rect.height + 1) {
              card.style.minHeight = `${height}px`;
              card.style.gridRowEnd = `span ${Math.ceil(height + gap)}`;
            }
          }
          start = boundary.bottom + gap;
        }
      }
      cards.forEach((card) => writtenStyles.set(card, card.getAttribute('style')));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(pack);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const mutations = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.attributeName !== 'style' ||
            !(record.target instanceof HTMLElement) ||
            writtenStyles.get(record.target) !== record.target.getAttribute('style'),
        )
      )
        schedule();
    });
    mutations.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'open'],
    });
    desktop.addEventListener('change', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      desktop.removeEventListener('change', schedule);
      delete root.dataset.packed;
      cards.forEach(clearCard);
    };
  }, [enabled]);

  return (
    <div ref={rootRef} className={enabled ? 'knowledge-bento-pack' : 'contents'}>
      {children}
    </div>
  );
}
