import type { SyntheticEvent } from 'react';

// Width proportional to the source ratio gives mixed photos a common height.
export function fitPhotoStrip(event: SyntheticEvent<HTMLElement>) {
  const photo = event.target;
  if (!(photo instanceof HTMLImageElement) || !photo.naturalHeight) return;
  let tile: HTMLElement = photo;
  while (tile.parentElement && tile.parentElement !== event.currentTarget)
    tile = tile.parentElement;
  if (tile.parentElement === event.currentTarget)
    tile.style.flexGrow = String(photo.naturalWidth / photo.naturalHeight);
}

// Preserve DOM and keyboard order while filling the next free column.
export function packPhotoGrid(grid: HTMLElement | null) {
  if (!grid || typeof ResizeObserver === 'undefined') return;
  let frame = 0;
  const pack = () => {
    frame = 0;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    grid.dataset.photoGrid = '';
    const cards = Array.from(grid.children).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    if (grid.hasAttribute('data-board')) balanceBoard(grid, cards, gap);
    const heights = cards.map((card) => card.offsetHeight);
    cards.forEach((card, i) => {
      card.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((heights[i] + gap) / 4));
    });
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(pack);
  };
  const resize = new ResizeObserver(schedule);
  const observe = () => {
    resize.disconnect();
    resize.observe(grid);
    for (const card of grid.children) resize.observe(card);
    pack();
  };
  const children = new MutationObserver(observe);
  children.observe(grid, { childList: true });
  observe();
  return () => {
    resize.disconnect();
    children.disconnect();
    cancelAnimationFrame(frame);
    delete grid.dataset.photoGrid;
    if (grid.hasAttribute('data-board')) {
      grid.style.removeProperty('grid-template-columns');
      for (const card of grid.children)
        if (card instanceof HTMLElement) card.style.removeProperty('grid-column-start');
    }
    for (const card of grid.children)
      if (card instanceof HTMLElement) card.style.removeProperty('grid-row-end');
  };
}
// Divide the available width so the columns finish at the same height.
// Each column's height is its captions plus width × sum of image heights per unit width.
function balanceBoard(grid: HTMLElement, cards: HTMLElement[], gap: number) {
  const visible = cards.filter((card) => card.offsetWidth);
  if (!visible.length) return;
  const count = Math.min(
    visible.length,
    Number(getComputedStyle(grid).getPropertyValue('--board-cols')) || 2,
  );
  const available = grid.clientWidth - gap * (count - 1);
  const width = available / count;
  const columns = Array.from({ length: count }, () => ({ ratio: 0, fixed: 0, estimate: 0 }));
  for (const card of visible) {
    const img = card.querySelector('img');
    const ratio = img?.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.625;
    const column = columns.reduce((a, b) => (a.estimate <= b.estimate ? a : b));
    column.ratio += ratio;
    column.fixed += (card.lastElementChild?.clientHeight ?? 0) + gap;
    column.estimate += width * ratio + 110 + gap;
    card.style.gridColumnStart = String(columns.indexOf(column) + 1);
  }
  const height =
    (available + columns.reduce((n, c) => n + c.fixed / c.ratio, 0)) /
    columns.reduce((n, c) => n + 1 / c.ratio, 0);
  grid.style.gridTemplateColumns = columns
    .map(
      (c) => Math.max(Math.min(width * 0.85, 152), (height - c.fixed) / c.ratio).toFixed(1) + 'fr',
    )
    .join(' ');
}
