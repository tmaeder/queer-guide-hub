import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { serviceWorkerScriptUrl } from '@/lib/serviceWorkerUrl';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import i18n from '@/i18n';
import { WifiOff } from '@/components/icons';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/** The persistent offline toast, so coming back online can dismiss it. */
const NETWORK_TOAST_ID = 'network-status';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PWAContextValue {
  /** Whether the app can be installed (beforeinstallprompt was captured) */
  canInstall: boolean;
  /** Whether the app is running in standalone/installed mode */
  isInstalled: boolean;
  /** Whether the browser is online */
  isOnline: boolean;
  /** Trigger the native install prompt */
  promptInstall: () => Promise<boolean>;
}

const PWAContext = createContext<PWAContextValue>({
  canInstall: false,
  isInstalled: false,
  isOnline: true,
  promptInstall: async () => false,
});

// eslint-disable-next-line react-refresh/only-export-components
export const usePWA = () => useContext(PWAContext);

export function PWAProvider({ children }: { children: ReactNode }) {
  const [canInstall, setCanInstall] = useState(false);
  const isOnline = useOnlineStatus();
  const previousOnline = useRef<boolean | undefined>(undefined);
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);

  const isInstalled =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      // iOS home-screen apps report this instead of (or as well as) the media query
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  // Capture install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      deferredPrompt.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    window.addEventListener('beforeinstallprompt', handler);

    // Detect when app gets installed
    const installedHandler = () => {
      setCanInstall(false);
      deferredPrompt.current = null;
    };
    window.addEventListener('appinstalled', installedHandler);

    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  // Network status tracking. The offline notice stays up for as long as the
  // connection is gone (a 5s toast left people offline with no sign of it),
  // and "Back online" takes its place.
  useEffect(() => {
    const previous = previousOnline.current;
    previousOnline.current = isOnline;
    if (previous === isOnline) return;
    if (isOnline && previous === false) {
      // Dismiss, then a fresh toast: reusing the id would keep the offline
      // description, because Sonner merges fields into an existing toast.
      toast.dismiss(NETWORK_TOAST_ID);
      toast.success(i18n.t('pwa.backOnline'), { duration: 3000 });
    } else if (!isOnline) {
      toast.warning(i18n.t('pwa.offline.title'), {
        id: NETWORK_TOAST_ID,
        description: i18n.t('pwa.offline.description'),
        icon: <WifiOff size={20} aria-hidden />,
        duration: Infinity,
      });
    }
  }, [isOnline]);

  // Service worker registration + update flow
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

    let disposed = false;
    let registration: ServiceWorkerRegistration | undefined;
    let installingWorker: ServiceWorker | null = null;
    let updateInterval: ReturnType<typeof setInterval> | undefined;
    let hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;

    // Listen before registration so an already-installed waiting worker cannot
    // activate in the small gap between register() resolving and handler setup.
    // A new worker taking over an existing client gets exactly one reload; the
    // first-ever controller on a fresh visit does not interrupt the session.
    const onControllerChange = () => {
      if (disposed) return;
      if (!hadController) {
        hadController = true;
        return;
      }
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const onInstallingStateChange = () => {
      if (
        !disposed &&
        installingWorker?.state === 'installed' &&
        navigator.serviceWorker.controller
      ) {
        installingWorker.postMessage('SKIP_WAITING');
      }
    };

    const onUpdateFound = () => {
      const nextWorker = registration?.installing ?? null;
      if (disposed || nextWorker === installingWorker) return;
      installingWorker?.removeEventListener('statechange', onInstallingStateChange);
      installingWorker = nextWorker;
      installingWorker?.addEventListener('statechange', onInstallingStateChange);
      onInstallingStateChange();
    };

    const registerSW = async () => {
      try {
        const currentRegistration = await navigator.serviceWorker.register(
          serviceWorkerScriptUrl(),
          {
            scope: '/',
          },
        );
        if (disposed) return;
        registration = currentRegistration;

        // Router changes must not remain behind a manual toast indefinitely:
        // an old controlled client would otherwise render its own 404 for a
        // route that already exists at the origin. Activate both workers that
        // were already waiting and updates discovered during this session.
        if (currentRegistration.waiting) {
          currentRegistration.waiting.postMessage('SKIP_WAITING');
        }

        currentRegistration.addEventListener('updatefound', onUpdateFound);
        // updatefound may have fired before register() resolved.
        onUpdateFound();

        // Do not wait for the browser's implementation-defined update check.
        // This is especially important for installed PWAs and long-lived tabs.
        currentRegistration.update().catch(() => {});

        // Periodically check for SW updates (every 60 min) for long-lived tabs
        updateInterval = setInterval(
          () => {
            currentRegistration.update().catch(() => {});
          },
          60 * 60 * 1000,
        );
      } catch (error) {
        console.debug('[SW] Registration failed:', error);
      }
    };

    // Register after the page has loaded to not compete with critical resources
    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW, { once: true });
    }

    return () => {
      disposed = true;
      window.removeEventListener('load', registerSW);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      registration?.removeEventListener('updatefound', onUpdateFound);
      installingWorker?.removeEventListener('statechange', onInstallingStateChange);
      if (updateInterval !== undefined) clearInterval(updateInterval);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt.current) return false;
    try {
      await deferredPrompt.current.prompt();
      const { outcome } = await deferredPrompt.current.userChoice;
      if (outcome === 'accepted') {
        setCanInstall(false);
        deferredPrompt.current = null;
        return true;
      }
    } catch {
      // prompt() can throw if already called
    }
    return false;
  }, []);

  return (
    <PWAContext.Provider value={{ canInstall, isInstalled, isOnline, promptInstall }}>
      {children}
    </PWAContext.Provider>
  );
}
