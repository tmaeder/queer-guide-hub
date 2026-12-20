/**
 * Text-first paint: keep the edge-rendered heading on screen until the route
 * has rendered its own.
 *
 * The edge puts the page's heading and lead paragraph into #root
 * (functions/_lib/routeBody.ts, functions/_lib/detail.ts) and src/index.css
 * shows them under a placeholder header until the app runs. createRoot()
 * clears #root, and the route's lazy chunk and data arrive after that, so left
 * alone the reader would go from text to a blank page and back to text. This
 * moves the element out of #root first and removes it once the route shows an
 * <h1> (or a short timeout passes, or the reader interacts).
 *
 * The element is fixed-position, so moving and removing it does not shift the
 * page. It is marked inert and aria-hidden as soon as it moves: from then on
 * the React page is the authoritative content, and assistive technology should
 * not read the page twice.
 */
const QUALIFIES = "main[data-prerendered='bot-ua']";
/** Longest the preview may cover the page. Routes without an <h1> end here. */
export const EDGE_PREVIEW_MAX_MS = 6000;

export function takeEdgePreview(root: HTMLElement): HTMLElement | null {
  const preview = root.querySelector<HTMLElement>(`:scope > ${QUALIFIES}`);
  // Same test as the stylesheet: only a body with an article heading is shown.
  if (!preview?.querySelector(':scope > article > h1')) return null;
  preview.removeAttribute('data-prerendered');
  preview.setAttribute('data-edge-preview', '');
  preview.setAttribute('aria-hidden', 'true');
  preview.setAttribute('inert', '');
  document.body.appendChild(preview);
  return preview;
}

export function releaseEdgePreview(
  preview: HTMLElement,
  root: HTMLElement,
  maxMs = EDGE_PREVIEW_MAX_MS,
): () => void {
  let done = false;
  const cleanups: Array<() => void> = [];
  const release = () => {
    if (done) return;
    done = true;
    for (const cleanup of cleanups) cleanup();
    preview.remove();
  };

  const ready = () => Boolean(root.querySelector('h1'));
  if (ready()) {
    release();
    return release;
  }

  const observer = new MutationObserver(() => {
    if (ready()) release();
  });
  observer.observe(root, { childList: true, subtree: true });
  cleanups.push(() => observer.disconnect());

  const timer = window.setTimeout(release, maxMs);
  cleanups.push(() => window.clearTimeout(timer));

  // A reader who starts using the page should not have it covered.
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) {
    window.addEventListener(type, release, { capture: true, once: true, passive: true });
    cleanups.push(() => window.removeEventListener(type, release, { capture: true }));
  }
  return release;
}
