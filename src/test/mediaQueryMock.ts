import { vi } from 'vitest';

class MockMediaQueryList extends EventTarget {
  readonly listeners = new Set<EventListenerOrEventListenerObject>();
  constructor(
    readonly media: string,
    public matches: boolean,
  ) {
    super();
  }
  addEventListener = vi.fn(
    (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: AddEventListenerOptions | boolean,
    ) => {
      if (type === 'change' && listener) this.listeners.add(listener);
      super.addEventListener(type, listener, options);
    },
  );
  removeEventListener = vi.fn(
    (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: EventListenerOptions | boolean,
    ) => {
      if (type === 'change' && listener) this.listeners.delete(listener);
      super.removeEventListener(type, listener, options);
    },
  );
  update(matches: boolean) {
    if (this.matches === matches) return;
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

/** Each matchMedia call returns a distinct live object, like the browser API. */
export function createMediaQueryMock(initial: Record<string, boolean> = {}) {
  const values = new Map(Object.entries(initial));
  const instances: MockMediaQueryList[] = [];
  const matchMedia = vi.fn((query: string) => {
    const media = new MockMediaQueryList(query, values.get(query) ?? false);
    instances.push(media);
    return media as unknown as MediaQueryList;
  });
  return {
    matchMedia,
    instances,
    setMatches(query: string, matches: boolean) {
      values.set(query, matches);
      for (const media of [...instances]) if (media.media === query) media.update(matches);
    },
    get listenerCount() {
      return instances.reduce((total, media) => total + media.listeners.size, 0);
    },
  };
}
