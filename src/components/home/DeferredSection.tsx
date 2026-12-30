import * as React from 'react';

interface DeferredSectionProps {
  children: React.ReactNode;
  /** Skeleton/placeholder shown until the section nears the viewport. */
  fallback?: React.ReactNode;
  /** Reserved height for the placeholder so deferred mounting causes no CLS. */
  minHeight?: number | string;
  rootMargin?: string;
  /**
   * Wait for scrolling, keyboard navigation or a pointer over this section. For heavy
   * sections (the homepage map pulls in maplibre, ~315 KB and seconds of main
   * thread) that can sit inside the margin at first paint on tall screens.
   */
  afterInteraction?: boolean;
}

function isPageTab(event: KeyboardEvent) {
  return (
    event.key === 'Tab' &&
    !event.defaultPrevented &&
    !(event.target instanceof Element && event.target.closest('[role="dialog"], dialog[open]'))
  );
}

/**
 * Defers mounting (and therefore data fetching) of a below-fold section until
 * it approaches the viewport. React.lazy only defers code — without this, every
 * homepage section fires its queries at first paint. Mounts immediately when
 * IntersectionObserver is unavailable (jsdom, ancient browsers).
 */
export function DeferredSection({
  children,
  fallback = null,
  minHeight,
  rootMargin = '800px 0px',
  afterInteraction = false,
}: DeferredSectionProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(() => typeof IntersectionObserver === 'undefined');
  const [interacted, setInteracted] = React.useState(!afterInteraction);

  React.useEffect(() => {
    if (interacted) return;
    const node = ref.current;
    const mark = () => setInteracted(true);
    const onKey = (event: KeyboardEvent) => {
      if (isPageTab(event)) mark();
    };
    // Typing in search and clicking filters should not start the map renderer.
    window.addEventListener('scroll', mark, { once: true, passive: true });
    window.addEventListener('keydown', onKey);
    node?.addEventListener('pointerenter', mark, { once: true });
    return () => {
      window.removeEventListener('scroll', mark);
      window.removeEventListener('keydown', onKey);
      node?.removeEventListener('pointerenter', mark);
    };
  }, [interacted]);

  React.useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(node);
    // Keyboard readers must be able to reach links in an offscreen section.
    // Mount before Tab's default focus movement instead of letting focus skip
    // an otherwise empty placeholder and jump past the section.
    const revealForKeyboard = (event: KeyboardEvent) => {
      if (isPageTab(event)) setVisible(true);
    };
    window.addEventListener('keydown', revealForKeyboard);
    return () => {
      io.disconnect();
      window.removeEventListener('keydown', revealForKeyboard);
    };
  }, [visible, rootMargin]);

  if (visible && interacted) return <>{children}</>;

  return (
    <div ref={ref} style={minHeight != null ? { minHeight } : undefined}>
      {fallback}
    </div>
  );
}
