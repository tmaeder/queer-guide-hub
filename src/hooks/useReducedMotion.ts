import { useSyncExternalStore } from 'react';

import { createMediaQueryStore } from '@/lib/mediaQueryStore';

const motion = createMediaQueryStore('(prefers-reduced-motion: reduce)');

function subscribe(onChange: () => void) {
  const unsubscribe = motion.subscribe(onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => {
    unsubscribe();
    observer.disconnect();
  };
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains('reduce-motion') || motion.getSnapshot();
}

/**
 * matchMedia-backed prefers-reduced-motion hook. Deliberately NOT the
 * motion/react hook: this file is imported by shell components, and the
 * framer import chained ~97 KB onto the entry chunk.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, motion.getServerSnapshot);
}
