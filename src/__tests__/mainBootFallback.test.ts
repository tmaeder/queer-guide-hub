import { afterEach, describe, expect, it, vi } from 'vitest';

const bootstrapLoaded = vi.fn();
const initialReviewPrefetch = vi.fn().mockResolvedValue(undefined);

vi.mock('@/index.css', () => ({}));
vi.mock('@/utils/assetHeal', () => ({ healBootAssets: vi.fn() }));
vi.mock('@/lib/r2ImageGuard', () => ({ installR2ImageGuard: vi.fn() }));
vi.mock('@/initialRoute', () => ({
  prefetchInitialReviewLanding: initialReviewPrefetch,
  preloadInitialRoute: vi.fn(),
}));
vi.mock('@/app-bootstrap', () => {
  bootstrapLoaded();
  return {};
});

describe('main boot', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('imports the app even when animation frames never fire', async () => {
    document.body.innerHTML = '<div id="root"><p>prerendered</p></div>';
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    // Fake timers would also fake requestAnimationFrame; keep it stubbed to never fire.
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);

    await import('@/main');
    expect(initialReviewPrefetch).not.toHaveBeenCalled();
    expect(raf).toHaveBeenCalled();
    expect(bootstrapLoaded).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(250);
    vi.useRealTimers();
    await vi.waitFor(() => expect(bootstrapLoaded).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(initialReviewPrefetch).toHaveBeenCalledTimes(1));
    expect(initialReviewPrefetch).toHaveBeenCalledWith(location.pathname, location.search);
    expect(bootstrapLoaded.mock.invocationCallOrder[0]).toBeLessThan(
      initialReviewPrefetch.mock.invocationCallOrder[0],
    );
  });
});
