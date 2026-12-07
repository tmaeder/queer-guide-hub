import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener('change', onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => {
    mql.removeEventListener('change', onChange);
    observer.disconnect();
  };
}

function getSnapshot(): boolean {
  return (
    document.documentElement.classList.contains('reduce-motion') || window.matchMedia(QUERY).matches
  );
}

/**
 * matchMedia-backed prefers-reduced-motion hook. Deliberately NOT the
 * motion/react hook: this file is imported by shell components, and the
 * framer import chained ~97 KB onto the entry chunk.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
