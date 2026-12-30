import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMediaQueryStore } from '../mediaQueryStore';
import { createMediaQueryMock } from '@/test/mediaQueryMock';

const QUERY = '(max-width: 767px)';
let media: ReturnType<typeof createMediaQueryMock>;
const disposers: Array<() => void> = [];
beforeEach(() => {
  media = createMediaQueryMock({ [QUERY]: false });
  vi.spyOn(window, 'matchMedia').mockImplementation(media.matchMedia);
});
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('media-query store', () => {
  it('reuses the native object for snapshot reads and releases it after the last subscription', () => {
    const store = createMediaQueryStore(QUERY);
    for (let i = 0; i < 10; i++) expect(store.getSnapshot()).toBe(false);
    expect(media.matchMedia).toHaveBeenCalledExactlyOnceWith(QUERY);
    expect(media.listenerCount).toBe(0);
    const dispose = store.subscribe(vi.fn());
    disposers.push(dispose);
    expect(media.listenerCount).toBe(1);
    dispose();
    expect(media.listenerCount).toBe(0);
    media.setMatches(QUERY, true);
    expect(store.getSnapshot()).toBe(true);
    expect(media.matchMedia).toHaveBeenCalledTimes(2);
  });

  it('keeps independent subscription lifetimes even when callbacks are identical', () => {
    const store = createMediaQueryStore(QUERY);
    const changed = vi.fn();
    const first = store.subscribe(changed);
    const second = store.subscribe(changed);
    disposers.push(first, second);
    expect(media.listenerCount).toBe(1);
    media.setMatches(QUERY, true);
    expect(changed).toHaveBeenCalledTimes(2);
    first();
    first();
    changed.mockClear();
    media.setMatches(QUERY, false);
    expect(changed).toHaveBeenCalledOnce();
    expect(media.listenerCount).toBe(1);
    second();
    expect(media.listenerCount).toBe(0);
    expect(media.instances[0].removeEventListener).toHaveBeenCalledOnce();
    changed.mockClear();
    media.setMatches(QUERY, true);
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps query values and notifications independent', () => {
    const otherQuery = '(prefers-reduced-motion: reduce)';
    const mobile = createMediaQueryStore(QUERY);
    const motion = createMediaQueryStore(otherQuery);
    const mobileChanged = vi.fn();
    const motionChanged = vi.fn();
    disposers.push(mobile.subscribe(mobileChanged), motion.subscribe(motionChanged));
    media.setMatches(QUERY, true);
    expect(mobile.getSnapshot()).toBe(true);
    expect(motion.getSnapshot()).toBe(false);
    expect(mobileChanged).toHaveBeenCalledOnce();
    expect(motionChanged).not.toHaveBeenCalled();
  });

  it('provides a server snapshot without allocating a native query', () => {
    media.setMatches(QUERY, true);
    const store = createMediaQueryStore(QUERY);
    expect(store.getServerSnapshot()).toBe(false);
    expect(media.matchMedia).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(true);
  });

  it('is safe without a browser or matchMedia implementation', () => {
    const store = createMediaQueryStore(QUERY);
    vi.stubGlobal('window', undefined);
    expect(store.getSnapshot()).toBe(false);
    expect(() => store.subscribe(vi.fn())()).not.toThrow();
    expect(media.matchMedia).not.toHaveBeenCalled();
  });
});
