import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

const { track, permission } = vi.hoisted(() => ({
  track: vi.fn(),
  permission: { allowed: false },
}));
vi.mock('@/utils/consentedAnalytics', () => ({ trackConsentedEvent: track }));
vi.mock('@/lib/analyticsConsent', () => ({ analyticsAllowed: () => permission.allowed }));
vi.mock('web-vitals', () => ({ onCLS: vi.fn(), onINP: vi.fn(), onLCP: vi.fn(), onTTFB: vi.fn() }));
import { installImagePerformance } from '../webVitals';

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  document.body.innerHTML = '';
  track.mockClear();
  permission.allowed = false;
  vi.unstubAllGlobals();
});

it('bounds failures, honours consent withdrawal, and never sends signed image URLs', () => {
  document.body.innerHTML =
    '<main><img src="https://img.queer.guide/private/file?token=secret"></main>';
  cleanup = installImagePerformance();
  const image = document.querySelector('img')!;
  fireEvent.error(image);
  expect(track).not.toHaveBeenCalled();
  permission.allowed = true;
  fireEvent.error(image);
  fireEvent.error(image);
  expect(track).toHaveBeenCalledTimes(1);
  expect(track.mock.calls[0]).toEqual([
    'image_failure',
    expect.objectContaining({ build: 'dev', device: 'desktop', priority: 'normal' }),
  ]);
  expect(JSON.stringify(track.mock.calls)).not.toMatch(/secret|token|private\/file/);
  for (let i = 0; i < 10; i++) {
    const next = document.createElement('img');
    document.querySelector('main')!.append(next);
    fireEvent.error(next);
  }
  expect(track).toHaveBeenCalledTimes(5);
  permission.allowed = false;
  fireEvent.error(document.createElement('img'));
  expect(track).toHaveBeenCalledTimes(5);
});

it('records at most ten main-content image timings and disconnects observer', () => {
  let callback: PerformanceObserverCallback;
  const disconnect = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      static supportedEntryTypes = ['resource'];
      constructor(cb: PerformanceObserverCallback) {
        callback = cb;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  document.body.innerHTML =
    '<main><img src="/images/fallback/susan-wilkinson-IsM1xDqN-a8-unsplash.webp"></main><img id="chrome" src="/images/fallback/susan-wilkinson-IsM1xDqN-a8-unsplash.webp">';
  Object.defineProperty(document.querySelector('main img'), 'currentSrc', {
    value: 'https://img.queer.guide/photo?token=private',
  });
  cleanup = installImagePerformance();
  expect(observe).toHaveBeenCalledWith({ type: 'resource', buffered: true });
  const entries = Array.from({ length: 15 }, () => ({
    initiatorType: 'img',
    duration: 234.6,
    name: 'https://img.queer.guide/photo?token=private',
  }));
  const list = { getEntries: () => entries } as unknown as PerformanceObserverEntryList;
  callback!(list, {} as PerformanceObserver);
  expect(track).not.toHaveBeenCalled();
  permission.allowed = true;
  callback!(list, {} as PerformanceObserver);
  expect(track).toHaveBeenCalledTimes(10);
  expect(track.mock.calls[0]).toEqual(['image_timing', expect.objectContaining({ ms: '235' })]);
  expect(JSON.stringify(track.mock.calls)).not.toMatch(/token|private|https:/);
  expect(disconnect).toHaveBeenCalled();
});
