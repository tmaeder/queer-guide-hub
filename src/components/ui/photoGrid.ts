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
    for (const card of grid.children)
      if (card instanceof HTMLElement) card.style.removeProperty('grid-row-end');
  };
}
