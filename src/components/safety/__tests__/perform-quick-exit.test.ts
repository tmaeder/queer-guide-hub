/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { NEUTRAL_URL, performQuickExit, quickExitEnabled } from '../perform-quick-exit';

const realLocation = window.location;

afterEach(() => {
  Object.defineProperty(window, 'location', { writable: true, value: realLocation });
  vi.restoreAllMocks();
});

describe('performQuickExit', () => {
  it('rewrites the current entry to a SAME-origin path, then leaves', () => {
    const replace = vi.fn();
    const replaceState = vi.spyOn(window.history, 'replaceState');
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...realLocation, replace, href: 'https://queer.guide/messages/abc' },
    });
    performQuickExit();
    // A cross-origin URL here throws SecurityError in every browser; that was
    // the bug (it was swallowed, so nothing was rewritten).
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    expect(replace).toHaveBeenCalledWith(NEUTRAL_URL);
  });

  it('still leaves when history cannot be rewritten', () => {
    const replace = vi.fn();
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...realLocation, replace },
    });
    expect(() => performQuickExit()).not.toThrow();
    expect(replace).toHaveBeenCalledWith(NEUTRAL_URL);
  });
});

describe('quickExitEnabled', () => {
  it('is on only for an explicit true', () => {
    expect(quickExitEnabled({ quick_exit: true })).toBe(true);
    expect(quickExitEnabled({ quick_exit: 'true' })).toBe(false);
    expect(quickExitEnabled({})).toBe(false);
    expect(quickExitEnabled(null)).toBe(false);
  });
});
