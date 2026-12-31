import type { SyntheticEvent } from 'react';

// Width proportional to the source ratio gives mixed photos a common height.
function photoTile(event: SyntheticEvent<HTMLElement>) {
  const photo = event.target;
  if (!(photo instanceof HTMLImageElement) || !photo.naturalHeight || !photo.naturalWidth) return;
  let tile: HTMLElement = photo;
  while (tile.parentElement && tile.parentElement !== event.currentTarget)
    tile = tile.parentElement;
  if (tile.parentElement !== event.currentTarget) return;
  return { tile, ratio: photo.naturalWidth / photo.naturalHeight };
}

export function fitPhotoStrip(event: SyntheticEvent<HTMLElement>) {
  const item = photoTile(event);
  if (item) item.tile.style.flexGrow = String(item.ratio);
}

// Wrap near 7rem high. Both basis and growth follow the photo ratio so
// mixed formats share a baseline, including rows of narrow portraits.
export function fitPhotoRows(event: SyntheticEvent<HTMLElement>) {
  const item = photoTile(event);
  if (!item) return;
  const { tile, ratio } = item;
  tile.style.flex = `${ratio * 10} 1 ${ratio * 7}rem`;
  tile.style.maxWidth = `${ratio * 20}rem`;
}

// Measure in normal flow first. An image load or a text wrap can change the
// natural height even when the previous grid area is still the same size.
export function packPhotoGrid(grid: HTMLElement | null) {
  if (!grid || typeof ResizeObserver === 'undefined') return;
  let frame = 0;
  const reset = () => {
    delete grid.dataset.singlePhoto;
    grid.dataset.photoGrid = 'measure';
    grid.style.removeProperty('grid-template-columns');
    grid.style.removeProperty('--photo-gap');
    const cards = Array.from(grid.children).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    for (const card of cards) {
      card.style.removeProperty('grid-column-start');
      card.style.removeProperty('grid-row-end');
      card.style.removeProperty('--photo-end-gap');
    }
    return cards;
  };
  const pack = () => {
    frame = 0;
    const cards = reset();
    const style = getComputedStyle(grid);
    const gap = Math.round(parseFloat(style.columnGap) || 0);
    const tracks = style.gridTemplateColumns.split(' ').length;
    const visible = cards.filter((card) => card.offsetWidth);
    if (!visible.length) {
      delete grid.dataset.photoGrid;
      return;
    }
    const home = grid.hasAttribute('data-board');
    const minWidth = grid.hasAttribute('data-flexible-columns') ? 156 : 208;
    let count = Math.min(visible.length, tracks);
    if (
      !home &&
      visible.length === count + 1 &&
      grid.clientWidth >= visible.length * minWidth + gap * count
    )
      count++;
    if (!home && count === 4 && visible.length === 6) count = 3;
    if (count < 2) {
      if (visible.length === 1) grid.dataset.singlePhoto = '';
      delete grid.dataset.photoGrid;
      return;
    }
    grid.style.setProperty('--photo-gap', gap + 'px');
    balanceBoard(grid, visible, count, gap, home);
    grid.dataset.photoGrid = '';
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(pack);
  };
  const resize = new ResizeObserver(schedule);
  const observe = () => {
    resize.disconnect();
    resize.observe(grid);
    for (const card of grid.children) {
      resize.observe(card);
      for (const child of card.children) resize.observe(child);
    }
    pack();
  };
  const children = new MutationObserver(observe);
  children.observe(grid, { childList: true });
  grid.addEventListener('load', schedule, true);
  observe();
  return () => {
    resize.disconnect();
    children.disconnect();
    grid.removeEventListener('load', schedule, true);
    cancelAnimationFrame(frame);
    reset();
    delete grid.dataset.photoGrid;
  };
}

function balanceBoard(
  grid: HTMLElement,
  cards: HTMLElement[],
  count: number,
  gap: number,
  home: boolean,
) {
  // Short, mixed-format lists have few cards to absorb unused height.
  const flexibleWidths = grid.hasAttribute('data-flexible-columns') && cards.length < count * 2;
  const available = grid.clientWidth - gap * (count - 1);
  const width = available / count;
  const columns = Array.from({ length: count }, () => ({
    ratio: 0,
    estimate: 0,
    cards: [] as HTMLElement[],
  }));
  for (const card of cards) {
    const img = card.querySelector('img');
    const ratio =
      home && img?.naturalWidth
        ? img.naturalHeight / img.naturalWidth
        : Array.from(card.querySelectorAll('img')).reduce(
            (sum, photo) => sum + photo.clientHeight,
            0,
          ) / card.offsetWidth || 0.625;
    const column = columns.reduce((a, b) => (a.estimate <= b.estimate ? a : b));
    column.ratio += ratio;
    column.estimate += (home ? width * ratio + 110 : card.offsetHeight) + gap;
    column.cards.push(card);
  }
  columns.forEach((column, i) =>
    column.cards.forEach((card) => {
      card.style.gridColumnStart = String(i + 1);
    }),
  );
  // Try the natural widths and a bounded correction in either direction.
  // Wider cards enlarge photos, but can also shorten long descriptions.
  const template = (values: number[]) =>
    values.map((v) => 'minmax(0,' + v.toFixed(2) + 'fr)').join(' ');
  const uniform = template(columns.map(() => width));
  const measure = () =>
    columns.map((col) => col.cards.reduce((h, c) => h + c.offsetHeight + gap, 0));
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  grid.style.gridTemplateColumns = uniform;
  let best = uniform;
  let heights = measure();
  const start = heights;
  const target =
    columns.reduce((n, c, i) => n + start[i] / c.ratio, 0) /
    columns.reduce((n, c) => n + 1 / c.ratio, 0);
  for (const factor of [1, -0.5, 0.5]) {
    if (spread(heights) <= count || cards.length > 80) break;
    const candidate = template(
      columns.map((col, i) => {
        const ideal = width + (factor * (target - start[i])) / col.ratio;
        if (flexibleWidths)
          return Math.max(Math.min(width * 0.72, 116), Math.min(width * 1.65, ideal));
        return home
          ? Math.max(Math.min(width * 0.85, 152), ideal)
          : Math.max(width * 0.8, Math.min(width * 1.25, ideal));
      }),
    );
    grid.style.gridTemplateColumns = candidate;
    const actual = measure();
    if (spread(actual) < spread(heights)) {
      heights = actual;
      best = candidate;
    }
  }
  grid.style.gridTemplateColumns = best;
  // Allocate rounding and any remaining difference across the whole column.
  const sizes = new Map(cards.map((card) => [card, card.offsetHeight]));
  const bottom = Math.max(...heights);
  columns.forEach((col, i) => {
    // Illustrated placeholders can grow without distorting a photograph.
    const flexible = col.cards.filter((card) => card.querySelector('[data-fallback="station"]'));
    const fill = new Set(flexible.length ? flexible : col.cards);
    const extra = (bottom - heights[i]) / fill.size;
    let allocated = 0;
    col.cards.forEach((card, j) => {
      const end = j === col.cards.length - 1;
      const previous = Math.round(allocated * extra);
      if (fill.has(card)) allocated++;
      const delta = Math.round(allocated * extra) - previous;
      if (end) card.style.setProperty('--photo-end-gap', '0px');
      const span = (sizes.get(card) ?? 0) + (end ? 0 : gap) + delta;
      card.style.gridRowEnd = 'span ' + Math.max(1, span);
    });
  });
}
