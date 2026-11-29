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

describe('PWAProvider', () => {
  let online = true;
  let originalDescriptor: PropertyDescriptor | undefined;
  beforeEach(() => {
    vi.clearAllMocks();
    online = true;
    originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  });
  afterEach(() => {
    cleanup();
    if (originalDescriptor) Object.defineProperty(navigator, 'onLine', originalDescriptor);
    else Reflect.deleteProperty(navigator, 'onLine');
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
});
