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
