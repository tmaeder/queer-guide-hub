/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useActiveSection } from '../useActiveSection';

const realIntersectionObserver = globalThis.IntersectionObserver;

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  if (realIntersectionObserver) globalThis.IntersectionObserver = realIntersectionObserver;
  else delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
});

describe('useActiveSection', () => {
  it('tracks the most visible section and allows an immediate navigation selection', () => {
    let callback: IntersectionObserverCallback | null = null;
    const observe = vi.fn();
    const disconnect = vi.fn();

    class MockIntersectionObserver {
      constructor(next: IntersectionObserverCallback) {
        callback = next;
      }

      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = () => [];
    }

    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;

    const first = document.createElement('section');
    first.id = 'first';
    const second = document.createElement('section');
    second.id = 'second';
    document.body.append(first, second);

    const { result, unmount } = renderHook(() => useActiveSection(['first', 'second']));
    expect(result.current[0]).toBe('first');
    expect(observe).toHaveBeenCalledWith(first);
    expect(observe).toHaveBeenCalledWith(second);

    act(() => {
      callback?.(
        [
          { target: first, isIntersecting: true, intersectionRatio: 0.2 },
          { target: second, isIntersecting: true, intersectionRatio: 0.8 },
        ] as unknown as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      );
    });
    expect(result.current[0]).toBe('second');

    act(() => result.current[1]('first'));
    expect(result.current[0]).toBe('first');

    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
