/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StrictMode } from 'react';
import { render, screen, act, waitFor, cleanup } from '@testing-library/react';
import { toast } from 'sonner';
import i18n from '@/i18n';
import { PWAProvider, usePWA } from '../PWAProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

function Inner() {
  const ctx = usePWA();
  return <span>{ctx?.canInstall ? 'yes' : 'no'}</span>;
}

function makeWorker(state: ServiceWorkerState = 'installing') {
  return Object.assign(new EventTarget(), { state, postMessage: vi.fn() });
}

function makeRegistration(installing: ReturnType<typeof makeWorker> | null = null) {
  return Object.assign(new EventTarget(), {
    installing,
    waiting: null as ReturnType<typeof makeWorker> | null,
    update: vi.fn().mockResolvedValue(undefined),
  });
}

function installServiceWorkerMock(register: () => Promise<ReturnType<typeof makeRegistration>>) {
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: {},
    register: vi.fn(register),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker });
  return serviceWorker;
}

describe('PWAProvider', () => {
  let online = true;
  let originalDescriptor: PropertyDescriptor | undefined;
  let originalServiceWorker: PropertyDescriptor | undefined;
  beforeEach(() => {
    vi.clearAllMocks();
    online = true;
    originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  });
  afterEach(() => {
    cleanup();
    if (originalDescriptor) Object.defineProperty(navigator, 'onLine', originalDescriptor);
    else Reflect.deleteProperty(navigator, 'onLine');
    if (originalServiceWorker)
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    else Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('provides context', () => {
    render(
      <PWAProvider>
        <Inner />
      </PWAProvider>,
    );
    expect(screen.getByText('no')).toBeInTheDocument();
  });

  it('shows a localized offline toast (no hardcoded English)', () => {
    render(
      <PWAProvider>
        <Inner />
      </PWAProvider>,
    );
    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(toast.warning).toHaveBeenCalledWith(
      i18n.t('pwa.offline.title'),
      expect.objectContaining({
        description: i18n.t('pwa.offline.description'),
        // Stays up for as long as the connection is gone…
        duration: Infinity,
        id: 'network-status',
      }),
    );
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    // …and coming back dismisses it before "Back online" appears.
    expect(toast.dismiss).toHaveBeenCalledWith('network-status');
    expect(toast.success).toHaveBeenCalledWith(i18n.t('pwa.backOnline'), expect.anything());
    // Translation keys must resolve to real copy, not echo the key back.
    expect(i18n.t('pwa.offline.title')).not.toBe('pwa.offline.title');
  });

  it('shares status with trip consumers and only toasts on connection changes', () => {
    function NetworkStatus() {
      const online = useOnlineStatus();
      const pwa = usePWA();
      return <span>{`${pwa.isOnline}:${online}`}</span>;
    }
    const add = vi.spyOn(window, 'addEventListener');
    render(
      <PWAProvider>
        <NetworkStatus />
        <NetworkStatus />
      </PWAProvider>,
    );
    expect(add.mock.calls.filter(([type]) => ['online', 'offline'].includes(type))).toHaveLength(2);
    expect(toast.success).not.toHaveBeenCalled();
    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getAllByText('false:false')).toHaveLength(2);
    act(() => window.dispatchEvent(new Event('offline')));
    expect(toast.warning).toHaveBeenCalledOnce();
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getAllByText('true:true')).toHaveLength(2);
    act(() => window.dispatchEvent(new Event('online')));
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it('shows persistent notice when mounted offline without announcing online on initial mount', () => {
    online = false;
    render(
      <StrictMode>
        <PWAProvider>
          <Inner />
        </PWAProvider>
      </StrictMode>,
    );
    expect(toast.warning).toHaveBeenCalledOnce();
    expect(toast.warning).toHaveBeenCalledWith(
      i18n.t('pwa.offline.title'),
      expect.objectContaining({ duration: Infinity, id: 'network-status' }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('activates an already-waiting production service worker automatically', async () => {
    vi.stubEnv('PROD', true);
    const postMessage = vi.fn();
    const registration = Object.assign(new EventTarget(), {
      waiting: { postMessage },
      installing: null,
      update: vi.fn().mockResolvedValue(undefined),
    });
    const serviceWorker = Object.assign(new EventTarget(), {
      controller: {},
      register: vi.fn().mockResolvedValue(registration),
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: serviceWorker,
    });

    render(
      <PWAProvider>
        <Inner />
      </PWAProvider>,
    );

    await waitFor(() => {
      expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
      expect(postMessage).toHaveBeenCalledWith('SKIP_WAITING');
      expect(registration.update).toHaveBeenCalledOnce();
    });
  });

  describe('service-worker lifecycle', () => {
    const HOUR = 60 * 60 * 1000;

    beforeEach(() => {
      vi.stubEnv('PROD', true);
      vi.useFakeTimers();
      vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
    });

    afterEach(() => {
      cleanup();
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it('ignores registration that resolves after unmount', async () => {
      const registration = makeRegistration();
      registration.waiting = makeWorker('installed');
      let resolve!: (value: typeof registration) => void;
      const pending = new Promise<typeof registration>((finish) => {
        resolve = finish;
      });
      const serviceWorker = installServiceWorkerMock(() => pending);
      const schedule = vi.spyOn(globalThis, 'setInterval');
      const listen = vi.spyOn(registration, 'addEventListener');
      const { unmount } = render(
        <PWAProvider>
          <Inner />
        </PWAProvider>,
      );
      expect(serviceWorker.register).toHaveBeenCalledOnce();
      unmount();
      await act(async () => {
        resolve(registration);
      });
      expect(registration.waiting.postMessage).not.toHaveBeenCalled();
      expect(registration.update).not.toHaveBeenCalled();
      expect(listen).not.toHaveBeenCalled();
      expect(schedule).not.toHaveBeenCalled();
    });

    it('observes a worker already installing when registration resolves', async () => {
      const worker = makeWorker();
      const registration = makeRegistration(worker);
      installServiceWorkerMock(async () => registration);
      render(
        <PWAProvider>
          <Inner />
        </PWAProvider>,
      );
      await act(async () => {});
      act(() => {
        worker.state = 'installed';
        worker.dispatchEvent(new Event('statechange'));
      });
      expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith('SKIP_WAITING');
    });

    it('releases registration and worker listeners, and stops polling on unmount', async () => {
      const worker = makeWorker();
      const registration = makeRegistration(worker);
      const serviceWorker = installServiceWorkerMock(async () => registration);
      const unlistenRegistration = vi.spyOn(registration, 'removeEventListener');
      const unlistenWorker = vi.spyOn(worker, 'removeEventListener');
      const unlistenController = vi.spyOn(serviceWorker, 'removeEventListener');
      const { unmount } = render(
        <PWAProvider>
          <Inner />
        </PWAProvider>,
      );
      await act(async () => {});
      act(() => registration.dispatchEvent(new Event('updatefound')));
      expect(registration.update).toHaveBeenCalledOnce();
      act(() => vi.advanceTimersByTime(HOUR));
      expect(registration.update).toHaveBeenCalledTimes(2);
      unmount();
      expect(unlistenRegistration).toHaveBeenCalledWith('updatefound', expect.any(Function));
      expect(unlistenWorker).toHaveBeenCalledWith('statechange', expect.any(Function));
      expect(unlistenController).toHaveBeenCalledWith('controllerchange', expect.any(Function));
      const laterWorker = makeWorker('installed');
      act(() => {
        worker.state = 'installed';
        worker.dispatchEvent(new Event('statechange'));
        registration.installing = laterWorker;
        registration.dispatchEvent(new Event('updatefound'));
        laterWorker.dispatchEvent(new Event('statechange'));
        vi.advanceTimersByTime(HOUR);
      });
      expect(worker.postMessage).not.toHaveBeenCalled();
      expect(laterWorker.postMessage).not.toHaveBeenCalled();
      expect(registration.update).toHaveBeenCalledTimes(2);
    });

    it('keeps one observer per installing worker and detaches replaced workers', async () => {
      const first = makeWorker();
      const second = makeWorker();
      const registration = makeRegistration(first);
      installServiceWorkerMock(async () => registration);
      const listen = vi.spyOn(first, 'addEventListener');
      const unlisten = vi.spyOn(first, 'removeEventListener');
      render(
        <PWAProvider>
          <Inner />
        </PWAProvider>,
      );
      await act(async () => {});
      act(() => {
        registration.dispatchEvent(new Event('updatefound'));
        registration.dispatchEvent(new Event('updatefound'));
      });
      expect(listen).toHaveBeenCalledExactlyOnceWith('statechange', expect.any(Function));
      act(() => {
        registration.installing = second;
        registration.dispatchEvent(new Event('updatefound'));
        first.state = 'installed';
        first.dispatchEvent(new Event('statechange'));
        second.state = 'installed';
        second.dispatchEvent(new Event('statechange'));
      });
      expect(unlisten).toHaveBeenCalledWith('statechange', expect.any(Function));
      expect(first.postMessage).not.toHaveBeenCalled();
      expect(second.postMessage).toHaveBeenCalledExactlyOnceWith('SKIP_WAITING');
    });

    it('only lets the mounted StrictMode instance own an update timer', async () => {
      const registration = makeRegistration();
      installServiceWorkerMock(async () => registration);
      const schedule = vi.spyOn(globalThis, 'setInterval');
      const { unmount } = render(
        <StrictMode>
          <PWAProvider>
            <Inner />
          </PWAProvider>
        </StrictMode>,
      );
      await act(async () => {});
      expect(registration.update).toHaveBeenCalledOnce();
      expect(schedule).toHaveBeenCalledOnce();
      expect(schedule).toHaveBeenCalledWith(expect.any(Function), HOUR);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not register after unmount while the page is still loading', () => {
      vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
      const registration = makeRegistration();
      const serviceWorker = installServiceWorkerMock(async () => registration);
      const { unmount } = render(
        <PWAProvider>
          <Inner />
        </PWAProvider>,
      );
      unmount();
      act(() => window.dispatchEvent(new Event('load')));
      expect(serviceWorker.register).not.toHaveBeenCalled();
    });
  });
});
