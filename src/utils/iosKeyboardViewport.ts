/**
 * Recovers the viewport height iOS loses after closing the keyboard.
 *
 * In the installed (home screen) app, iOS can keep using the viewport height it
 * had while the keyboard was open. Everything `position: fixed` then hangs
 * above a keyboard that is gone: the dock sits mid-screen and the track ground
 * ends just below it. Seen on a real phone 2026-12-27; the related report is
 * WebKit bug 254861. Chromium does not reproduce it.
 *
 * Once no text field has focus and the fixed box is still far shorter than the
 * tallest one seen at this width, in order:
 *   1. scroll by one pixel and back,
 *   2. take the layout out of the render tree and put it back in the same task
 *      (nothing is painted in between), which makes WebKit lay it out again,
 *   3. publish the missing height as `--viewport-lost`. The dock and the track
 *      ground extend downwards by it, so they are right even if iOS stays wrong.
 *
 * Installed app only: in a Safari tab the browser bars change the height too.
 */
const LOST_VAR = '--viewport-lost';
/** Any keyboard is taller than this; status bar changes are far smaller. */
const MIN_LOSS = 120;
/** The keyboard's closing animation has ended by then. */
const SETTLE_MS = 400;

const NON_TEXT_INPUTS = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/;

function keyboardMayBeOpen(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.test(el.type);
  // An iframe hides which of its fields has focus, so assume a text field.
  return (
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLIFrameElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

function nudgeScroll() {
  const { scrollX, scrollY } = window;
  // Upwards at the page end, where scrolling further down does nothing.
  window.scrollTo({ left: scrollX, top: scrollY > 0 ? scrollY - 1 : 1, behavior: 'instant' });
  window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
}

function relayout() {
  const layout = document.querySelector<HTMLElement>('.site-layout');
  if (!layout) return;
  const { scrollX, scrollY } = window;
  const focused = document.activeElement;
  const display = layout.style.display;
  layout.style.display = 'none';
  void layout.offsetHeight;
  layout.style.display = display;
  void layout.offsetHeight;
  window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
  if (focused instanceof HTMLElement && layout.contains(focused)) {
    focused.focus({ preventScroll: true });
  }
}

export function installIosKeyboardViewportFix(): () => void {
  // `navigator.standalone` exists only on iOS and is true only when installed.
  if ((navigator as Navigator & { standalone?: boolean }).standalone !== true) return () => {};

  const root = document.documentElement;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1';
  document.body.appendChild(probe);

  /** Tallest fixed box per width, so rotating does not look like a loss. */
  const tallest = new Map<number, number>();
  let timer = 0;
  let step = 0;

  const clear = () => {
    step = 0;
    root.style.removeProperty(LOST_VAR);
  };

  const check = () => {
    timer = 0;
    // Pinch zoom changes the visual viewport on purpose.
    if ((window.visualViewport?.scale ?? 1) > 1.01) return;
    const { width, height } = probe.getBoundingClientRect();
    const key = Math.round(width);
    const full = Math.max(tallest.get(key) ?? 0, height);
    tallest.set(key, full);

    if (keyboardMayBeOpen()) {
      clear();
      return;
    }
    const lost = Math.round(full - height);
    if (lost < MIN_LOSS) {
      clear();
      return;
    }
    if (step < 2) {
      if (step === 0) nudgeScroll();
      else relayout();
      step += 1;
      schedule(100);
      return;
    }
    root.style.setProperty(LOST_VAR, `${lost}px`);
  };

  function schedule(delay = SETTLE_MS) {
    window.clearTimeout(timer);
    timer = window.setTimeout(check, delay);
  }
  const onChange = () => schedule();
  // Scrolling is where the misplaced dock shows, and iOS may recover on its
  // own then. Do not restart a pending check: a long scroll would starve it.
  const onScroll = () => {
    if (!timer) schedule();
  };

  const viewport = window.visualViewport;
  document.addEventListener('focusin', onChange);
  document.addEventListener('focusout', onChange);
  window.addEventListener('resize', onChange);
  window.addEventListener('pageshow', onChange);
  window.addEventListener('scroll', onScroll, { passive: true });
  viewport?.addEventListener('resize', onChange);
  check();

  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('focusin', onChange);
    document.removeEventListener('focusout', onChange);
    window.removeEventListener('resize', onChange);
    window.removeEventListener('pageshow', onChange);
    window.removeEventListener('scroll', onScroll);
    viewport?.removeEventListener('resize', onChange);
    probe.remove();
    clear();
  };
}
