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
    balanceBoard(grid, cards, gap);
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
    grid.style.removeProperty('grid-template-columns');
    for (const card of grid.children)
      if (card instanceof HTMLElement) {
        card.style.removeProperty('grid-column-start');
        card.style.removeProperty('grid-row-end');
      }
  };
}
// Divide the available width so the columns finish at the same height.
// Each column's height is its captions plus width × sum of image heights per unit width.
function balanceBoard(grid: HTMLElement, cards: HTMLElement[], gap: number) {
  const home = grid.hasAttribute('data-board');
  if (!home) {
    // Measure the original responsive tracks before applying per-column widths.
    grid.style.removeProperty('grid-template-columns');
    for (const card of cards) card.style.removeProperty('grid-column-start');
  }
  const visible = cards.filter((card) => card.offsetWidth);
  if (!visible.length) return;
  const style = getComputedStyle(grid);
  const tracks = home
    ? Number(style.getPropertyValue('--board-cols'))
    : style.gridTemplateColumns.split(' ').length;
  let count = Math.min(visible.length, tracks || 1);
  // Avoid a single card on its own when one more track still fits comfortably.
  if (
    !home &&
    visible.length === count + 1 &&
    grid.clientWidth >= visible.length * 208 + gap * count
  )
    count++;
  if (!home && count === 4 && visible.length === 6) count = 3;
  if (!home && (count < 2 || !visible.some((card) => card.querySelector('img')))) return;
  const available = grid.clientWidth - gap * (count - 1);
  const width = available / count;
  const columns = Array.from({ length: count }, () => ({ ratio: 0, fixed: 0, estimate: 0 }));
  const assignments = visible.map((card) => {
    const img = card.querySelector('img');
    const ratio =
      home && img?.naturalWidth
        ? img.naturalHeight / img.naturalWidth
        : !home && img?.clientHeight
          ? Math.min(card.offsetHeight, img.clientHeight) / card.offsetWidth
          : 0.625;
    const column = columns.reduce((a, b) => (a.estimate <= b.estimate ? a : b));
    column.ratio += ratio;
    column.fixed +=
      (home
        ? (card.lastElementChild?.clientHeight ?? 0)
        : Math.max(0, card.offsetHeight - width * ratio)) + gap;
    column.estimate += (home ? width * ratio + 110 : card.offsetHeight) + gap;
    return columns.indexOf(column) + 1;
  });
  if (columns.some((c) => !c.ratio)) return;
  visible.forEach((card, i) => {
    card.style.gridColumnStart = String(assignments[i]);
  });
  const height =
    (available + columns.reduce((n, c) => n + c.fixed / c.ratio, 0)) /
    columns.reduce((n, c) => n + 1 / c.ratio, 0);
  const template = columns
    .map((c) => {
      const ideal = (height - c.fixed) / c.ratio;
      const weight = home
        ? Math.max(Math.min(width * 0.85, 152), ideal)
        : Math.max(width * 0.8, Math.min(width * 1.25, ideal));
      return 'minmax(0,' + weight.toFixed(1) + 'fr)';
    })
    .join(' ');
  grid.style.gridTemplateColumns = template;
  if (!home && count === tracks) {
    // Narrower columns can wrap captions onto extra lines. Keep the better layout.
    const natural = columns.map((c) => c.estimate);
    const actual = columns.map(() => 0);
    visible.forEach((card, i) => {
      actual[assignments[i] - 1] += card.offsetHeight + gap;
    });
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    if (spread(actual) > spread(natural)) grid.style.removeProperty('grid-template-columns');
  }
}
