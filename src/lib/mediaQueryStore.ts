/** One native observer per fixed query, shared by mounted hook consumers. */
export function createMediaQueryStore(query: string) {
  let media: MediaQueryList | undefined;
  const listeners = new Set<() => void>();

  function getMedia() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    media ??= window.matchMedia(query);
    return media;
  }

  const notify = () => {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener();
    }
  };

  return {
    getSnapshot: () => getMedia()?.matches ?? false,
    getServerSnapshot: () => false,
    subscribe(onChange: () => void) {
      const current = getMedia();
      if (!current) return () => {};
      // Distinct subscriptions can legitimately use the same callback.
      const listener = () => onChange();
      listeners.add(listener);
      if (listeners.size === 1) current.addEventListener('change', notify);
      return () => {
        if (!listeners.delete(listener)) return;
        if (listeners.size === 0) {
          current.removeEventListener('change', notify);
          media = undefined;
        }
      };
    },
  };
}
