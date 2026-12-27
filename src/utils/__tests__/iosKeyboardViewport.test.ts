import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installIosKeyboardViewportFix } from '../iosKeyboardViewport';

const FULL = 932;
const SHRUNK = 595;
let height = FULL;
let width = 430;
let uninstall = () => {};
let input: HTMLInputElement;
let layout: HTMLElement;
let scrollTo: ReturnType<typeof vi.fn>;

const lost = () => document.documentElement.style.getPropertyValue('--viewport-lost');
const setStandalone = (value?: boolean) =>
  Object.defineProperty(navigator, 'standalone', { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers();
  height = FULL;
  width = 430;
  scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ width, height }) as DOMRect,
  );
  document.body.innerHTML = '<div class="site-layout"><input /></div>';
  layout = document.querySelector('.site-layout')!;
  input = document.querySelector('input')!;
  setStandalone(true);
  uninstall = installIosKeyboardViewportFix();
});

afterEach(() => {
  uninstall();
  setStandalone(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('installIosKeyboardViewportFix', () => {
  it('compensates when iOS keeps the keyboard height', () => {
    input.focus();
    height = SHRUNK;
    vi.advanceTimersByTime(1000);
    expect(lost()).toBe('');
    input.blur();
    vi.advanceTimersByTime(1000);
    expect(scrollTo).toHaveBeenCalled();
    expect(lost()).toBe(`${FULL - SHRUNK}px`);
    expect(layout.style.display).toBe('');
  });

  it('does not compensate when the scroll nudge brings the height back', () => {
    input.focus();
    height = SHRUNK;
    input.blur();
    scrollTo.mockImplementation(() => {
      height = FULL;
    });
    vi.advanceTimersByTime(1000);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(lost()).toBe('');
  });

  it('drops the compensation once iOS recovers', () => {
    height = SHRUNK;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(1000);
    expect(lost()).not.toBe('');
    height = FULL;
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(1000);
    expect(lost()).toBe('');
  });

  it('leaves a healthy viewport and a rotation alone', () => {
    input.focus();
    input.blur();
    vi.advanceTimersByTime(1000);
    width = 932;
    height = 430;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(1000);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(lost()).toBe('');
  });

  it('does nothing outside the installed iOS app', () => {
    uninstall();
    setStandalone(false);
    uninstall = installIosKeyboardViewportFix();
    height = SHRUNK;
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(1000);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(lost()).toBe('');
  });
});
