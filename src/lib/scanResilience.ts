/**
 * scanResilience — keeps a flyer scan alive through a locked phone, an app
 * switch or a dropped connection.
 *
 * What goes wrong without it, on a phone:
 *  - The screen locks mid-upload. iOS suspends the page; when it comes back the
 *    socket is dead and the fetch either rejects ("Load failed") or hangs
 *    forever, because `functions.invoke` has no timeout of its own.
 *  - The train goes into a tunnel. The request fails with a TypeError and the
 *    whole scan used to end in an error card.
 *
 * `runResilient` wraps ONE network step (upload a page, analyze a flyer):
 *  - every attempt gets its own deadline, so a hung request ends;
 *  - before each attempt it waits until the browser is online AND the page is
 *    visible, so it never burns retries while the phone is in a pocket;
 *  - going offline, or coming back after the page was hidden for a while,
 *    aborts the attempt in flight and starts a fresh one at once instead of
 *    waiting for the deadline; those interruptions do not count as attempts;
 *  - only transient failures (network, timeout, 5xx, 408) are retried. A 4xx,
 *    a rate limit or a too-large file fails at once.
 *
 * Retrying an analyze call is only safe because the server deduplicates by the
 * caller's `client_scan_id` (see analyze-flyer): a retry after a lost response
 * gets the stored result instead of a second scan.
 */

export type InterruptReason = 'timeout' | 'offline' | 'resumed';

export class InterruptedError extends Error {
  readonly reason: InterruptReason;
  constructor(reason: InterruptReason) {
    // "timed out" keeps toUploadError's NETWORK_ERROR mapping.
    super(reason === 'timeout' ? 'request timed out' : `network ${reason}`);
    this.name = 'InterruptedError';
    this.reason = reason;
  }
}

export class CancelledError extends Error {
  constructor() {
    super('scan cancelled');
    this.name = 'CancelledError';
  }
}

/** A page hidden at least this long has very likely lost its sockets. */
export const RESUME_ABORT_AFTER_MS = 8_000;

// ── Environment ───────────────────────────────────────────────────────

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function isVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

export function canRunNow(): boolean {
  return isOnline() && isVisible();
}

/** Resolves once the browser is online and the page visible. Rejects on cancel. */
export function waitUntilResumable(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new CancelledError());
  if (canRunNow() || typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (canRunNow()) {
        cleanup();
        resolve();
      }
    };
    const onCancel = () => {
      cleanup();
      reject(new CancelledError());
    };
    function cleanup() {
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      signal?.removeEventListener('abort', onCancel);
    }
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    signal?.addEventListener('abort', onCancel);
  });
}

// ── In-flight registry: offline / resume interrupts every attempt ─────

const inflight = new Set<(reason: InterruptReason) => void>();
let listening = false;
let hiddenAt: number | null = null;

function ensureListeners() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', () => interruptAll('offline'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const hiddenFor = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (hiddenFor >= RESUME_ABORT_AFTER_MS) interruptAll('resumed');
  });
}

function interruptAll(reason: InterruptReason) {
  for (const interrupt of [...inflight]) interrupt(reason);
}

// ── Error classification ──────────────────────────────────────────────

/** HTTP status of a thrown error: our own `.status`, or a FunctionsHttpError's Response. */
export function statusOf(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const o = err as { status?: unknown; statusCode?: unknown; context?: { status?: unknown } };
  for (const v of [o.status, o.statusCode, o.context?.status]) {
    if (typeof v === 'number') return v;
  }
  return undefined;
}

/** True for failures that a later attempt can plausibly fix. */
export function isTransientError(err: unknown): boolean {
  if (err instanceof InterruptedError) return true;
  if (err instanceof CancelledError) return false;
  const status = statusOf(err);
  if (typeof status === 'number') return status >= 500 || status === 408;
  const name = (err as { name?: string })?.name ?? '';
  const message = ((err as { message?: string })?.message ?? String(err)).toLowerCase();
  if (name === 'FunctionsFetchError' || name === 'FunctionsRelayError' || name === 'AbortError') {
    return true;
  }
  return /failed to fetch|load failed|network|fetch failed|timed? ?out|connection|econnreset|socket/.test(
    message,
  );
}

// ── Runner ────────────────────────────────────────────────────────────

export interface RetryInfo {
  attempt: number;
  error: unknown;
  reason: InterruptReason | 'error';
}

export interface ResilientOptions {
  /** Deadline per attempt. */
  timeoutMs: number;
  /** Real attempts (interruptions by offline/resume do not count). Default 4. */
  attempts?: number;
  /** First backoff; doubles per attempt, capped at 15 s. Default 1 s. */
  baseDelayMs?: number;
  /** Cancels the whole step (the user pressed Start over). */
  signal?: AbortSignal;
  isRetryable?: (err: unknown) => boolean;
  onRetry?: (info: RetryInfo) => void;
}

const MAX_INTERRUPTIONS = 12;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onCancel);
      resolve();
    }, ms);
    const onCancel = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    signal?.addEventListener('abort', onCancel, { once: true });
  });
}

export async function runResilient<T>(
  task: (signal: AbortSignal) => Promise<T>,
  opts: ResilientOptions,
): Promise<T> {
  ensureListeners();
  const attempts = opts.attempts ?? 4;
  const base = opts.baseDelayMs ?? 1_000;
  const isRetryable = opts.isRetryable ?? isTransientError;
  let attempt = 0;
  let interruptions = 0;

  for (;;) {
    await waitUntilResumable(opts.signal);
    attempt++;

    const controller = new AbortController();
    // An object, not a `let`: TS narrows a closure-assigned let to its initial null.
    const state: { interrupted: InterruptReason | null } = { interrupted: null };
    const interrupt = (reason: InterruptReason) => {
      if (controller.signal.aborted) return;
      state.interrupted = reason;
      controller.abort(new InterruptedError(reason));
    };
    const timer = setTimeout(() => interrupt('timeout'), opts.timeoutMs);
    const onCancel = () => controller.abort(new CancelledError());
    opts.signal?.addEventListener('abort', onCancel, { once: true });
    inflight.add(interrupt);

    try {
      // Racing the task against the abort makes a task that ignores its signal
      // still end on time; the late result of such a task is simply dropped.
      return await new Promise<T>((resolve, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
          once: true,
        });
        task(controller.signal).then(resolve, reject);
      });
    } catch (err) {
      if (opts.signal?.aborted) throw new CancelledError();
      const reason = state.interrupted;
      const error = reason ? new InterruptedError(reason) : err;
      // Offline / came back from the lock screen: not the request's fault.
      const free = reason === 'offline' || reason === 'resumed';
      if (free && interruptions < MAX_INTERRUPTIONS) {
        interruptions++;
        attempt--;
        opts.onRetry?.({ attempt, error, reason });
        continue;
      }
      if (attempt >= attempts || !isRetryable(error)) throw error;
      opts.onRetry?.({ attempt, error, reason: reason ?? 'error' });
      await sleep(Math.min(base * 2 ** (attempt - 1), 15_000), opts.signal);
    } finally {
      clearTimeout(timer);
      inflight.delete(interrupt);
      opts.signal?.removeEventListener('abort', onCancel);
    }
  }
}

/** Run `fn` over `items` with at most `limit` in flight, preserving order. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
