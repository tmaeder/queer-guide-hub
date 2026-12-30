/** Register after page load and own every update listener/timer until disposal.
 * The browser's worker registration remains installed when this observer stops.
 */
export function installServiceWorkerUpdates(
  onUpdateAvailable: (registration: ServiceWorkerRegistration) => void,
): () => void {
  const serviceWorker = navigator.serviceWorker;
  const listeners = new Set<() => void>();
  const observedWorkers = new WeakSet<ServiceWorker>();
  let disposed = false;
  let updateInterval: ReturnType<typeof setInterval> | undefined;

  function listen(target: EventTarget, type: string, handler: () => void) {
    target.addEventListener(type, handler);
    const remove = () => {
      target.removeEventListener(type, handler);
      listeners.delete(remove);
    };
    listeners.add(remove);
    return remove;
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const remove of listeners) remove();
    if (updateInterval !== undefined) clearInterval(updateInterval);
  };

  const register = async () => {
    if (disposed) return;
    try {
      const registration = await serviceWorker.register('/sw.js', { scope: '/' });
      // StrictMode/remounts can dispose this observer while registration waits.
      if (disposed) return;
      if (registration.waiting) onUpdateAvailable(registration);
      if (disposed) return;

      const observeInstalling = () => {
        const worker = registration.installing;
        if (!worker || observedWorkers.has(worker)) return;
        observedWorkers.add(worker);
        const onStateChange = () => {
          if (disposed) return;
          if (worker.state === 'installed' && serviceWorker.controller) {
            onUpdateAvailable(registration);
          }
          if (['installed', 'activated', 'redundant'].includes(worker.state)) remove();
        };
        const remove = listen(worker, 'statechange', onStateChange);
        onStateChange();
      };
      listen(registration, 'updatefound', observeInstalling);
      observeInstalling();
      if (disposed) return;

      // First installation claims the page too; only reload later replacements.
      let hadController = Boolean(serviceWorker.controller);
      let refreshing = false;
      listen(serviceWorker, 'controllerchange', () => {
        if (!hadController) {
          hadController = true;
          return;
        }
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
      updateInterval = setInterval(
        () => {
          void registration.update().catch(() => {});
        },
        60 * 60 * 1000,
      );
    } catch (error) {
      if (!disposed) console.debug('[SW] Registration failed:', error);
    }
  };

  // Defer registration so it does not compete with critical page resources.
  if (document.readyState === 'complete') {
    void register();
  } else {
    const removeLoad = listen(window, 'load', () => {
      removeLoad();
      void register();
    });
  }
  return dispose;
}
