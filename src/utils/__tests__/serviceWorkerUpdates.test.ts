/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installServiceWorkerUpdates } from '../serviceWorkerUpdates';

class Worker extends EventTarget {
  constructor(public state: ServiceWorkerState = 'installing') {
    super();
  }
  postMessage = vi.fn();
}
class Registration extends EventTarget {
  installing: Worker | null = null;
  waiting: Worker | null = null;
  update = vi.fn().mockResolvedValue(undefined);
  unregister = vi.fn();
}
class Container extends EventTarget {
  controller: Worker | null = new Worker('activated');
  register = vi.fn();
}
class BrowserWindow extends EventTarget {
  location = { reload: vi.fn() };
}

let registration: Registration;
let container: Container;
let browser: BrowserWindow;
const notify = vi.fn();
const disposers: Array<() => void> = [];
function start() {
  const dispose = installServiceWorkerUpdates(notify);
  disposers.push(dispose);
  return dispose;
}
async function settle() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  notify.mockClear();
  registration = new Registration();
  container = new Container();
  container.register.mockResolvedValue(registration);
  browser = new BrowserWindow();
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  vi.stubGlobal('navigator', { serviceWorker: container });
  vi.stubGlobal('window', browser);
});
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('service worker update lifecycle', () => {
  it('waits for page load and cancels a pending load listener on disposal', async () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const dispose = start();
    expect(container.register).not.toHaveBeenCalled();
    dispose();
    browser.dispatchEvent(new Event('load'));
    await settle();
    expect(container.register).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('registers once on load with the existing worker URL and scope', async () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    start();
    browser.dispatchEvent(new Event('load'));
    browser.dispatchEvent(new Event('load'));
    await settle();
    expect(container.register).toHaveBeenCalledExactlyOnceWith('/sw.js', { scope: '/' });
    expect(vi.getTimerCount()).toBe(1);
  });

  it('stops polling on disposal and leaves the browser registration installed', async () => {
    const dispose = start();
    await settle();
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(registration.update).toHaveBeenCalledOnce();
    dispose();
    dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    expect(registration.update).toHaveBeenCalledOnce();
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it('does not attach observers when registration resolves after disposal', async () => {
    let resolve!: (value: Registration) => void;
    container.register.mockReturnValue(
      new Promise<Registration>((done) => {
        resolve = done;
      }),
    );
    registration.waiting = new Worker('installed');
    const dispose = start();
    dispose();
    resolve(registration);
    await settle();
    expect(notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    container.dispatchEvent(new Event('controllerchange'));
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it('keeps only the current observer after a StrictMode-style replay', async () => {
    let resolveFirst!: (value: Registration) => void;
    container.register.mockReturnValueOnce(
      new Promise<Registration>((done) => {
        resolveFirst = done;
      }),
    );
    registration.waiting = new Worker('installed');
    const disposeFirst = start();
    disposeFirst();
    const disposeCurrent = start();
    await settle();
    resolveFirst(registration);
    await settle();
    expect(notify).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    container.dispatchEvent(new Event('controllerchange'));
    expect(browser.location.reload).toHaveBeenCalledOnce();
    disposeCurrent();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores first claim and reloads only once on later controller changes', async () => {
    container.controller = null;
    const dispose = start();
    await settle();
    container.controller = new Worker('activated');
    container.dispatchEvent(new Event('controllerchange'));
    expect(browser.location.reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(browser.location.reload).toHaveBeenCalledOnce();
    dispose();
    container.dispatchEvent(new Event('controllerchange'));
    expect(browser.location.reload).toHaveBeenCalledOnce();
  });

  it('observes an in-progress worker once and releases its listener when installed', async () => {
    const worker = new Worker();
    const remove = vi.spyOn(worker, 'removeEventListener');
    registration.installing = worker;
    start();
    await settle();
    registration.dispatchEvent(new Event('updatefound'));
    registration.dispatchEvent(new Event('updatefound'));
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    worker.dispatchEvent(new Event('statechange'));
    expect(notify).toHaveBeenCalledExactlyOnceWith(registration);
    expect(remove).toHaveBeenCalledExactlyOnceWith('statechange', expect.any(Function));
  });

  it('removes updatefound and in-progress worker listeners on disposal', async () => {
    const worker = new Worker();
    registration.installing = worker;
    const dispose = start();
    await settle();
    dispose();
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    registration.dispatchEvent(new Event('updatefound'));
    expect(notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not notify on first installation or a redundant worker', async () => {
    container.controller = null;
    const worker = new Worker();
    registration.installing = worker;
    start();
    await settle();
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    const failedWorker = new Worker();
    registration.installing = failedWorker;
    registration.dispatchEvent(new Event('updatefound'));
    failedWorker.state = 'redundant';
    failedWorker.dispatchEvent(new Event('statechange'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('handles registration and periodic-update failures without leaked work', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    container.register.mockRejectedValueOnce(new Error('offline'));
    start();
    await settle();
    expect(debug).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    registration.update.mockRejectedValueOnce(new Error('offline'));
    start();
    await settle();
    vi.advanceTimersByTime(60 * 60 * 1000);
    await settle();
    expect(registration.update).toHaveBeenCalledOnce();
  });
});
