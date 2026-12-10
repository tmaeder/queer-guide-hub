/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CancelledError,
  InterruptedError,
  isTransientError,
  mapWithConcurrency,
  runResilient,
} from '../scanResilience';

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('isTransientError', () => {
  it('retries network, timeout and 5xx failures', () => {
    expect(isTransientError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransientError(new TypeError('Load failed'))).toBe(true);
    expect(isTransientError(new InterruptedError('timeout'))).toBe(true);
    expect(isTransientError(Object.assign(new Error('x'), { status: 503 }))).toBe(true);
    expect(isTransientError({ name: 'FunctionsFetchError', message: 'Failed to send' })).toBe(true);
    expect(isTransientError({ message: 'x', context: { status: 502 } })).toBe(true);
  });

  it('does not retry client errors, rate limits or a cancel', () => {
    expect(isTransientError(Object.assign(new Error('rate'), { status: 429 }))).toBe(false);
    expect(isTransientError(Object.assign(new Error('bad'), { status: 400 }))).toBe(false);
    expect(isTransientError({ message: 'x', context: { status: 413 } })).toBe(false);
    expect(isTransientError(new CancelledError())).toBe(false);
    expect(isTransientError(new Error('Unsupported file format'))).toBe(false);
  });
});

describe('runResilient', () => {
  beforeEach(() => {
    setOnline(true);
    setVisibility('visible');
  });
  afterEach(() => {
    vi.useRealTimers();
    setOnline(true);
    setVisibility('visible');
  });

  it('retries a transient failure and returns the later success', async () => {
    const task = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce('ok');
    const onRetry = vi.fn();
    await expect(runResilient(task, { timeoutMs: 1000, baseDelayMs: 1, onRetry })).resolves.toBe(
      'ok',
    );
    expect(task).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('fails at once on a non-transient error', async () => {
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    const task = vi.fn().mockRejectedValue(err);
    await expect(runResilient(task, { timeoutMs: 1000, baseDelayMs: 1 })).rejects.toBe(err);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('gives up after the configured attempts', async () => {
    const task = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      runResilient(task, { timeoutMs: 1000, baseDelayMs: 1, attempts: 3 }),
    ).rejects.toThrow('Failed to fetch');
    expect(task).toHaveBeenCalledTimes(3);
  });

  it('ends a hung request at its deadline and tries again', async () => {
    let calls = 0;
    const task = vi.fn((signal: AbortSignal) => {
      calls++;
      if (calls === 1) {
        // Never settles on its own; only the deadline can end it.
        return new Promise<string>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
        );
      }
      return Promise.resolve('second');
    });
    await expect(runResilient(task, { timeoutMs: 20, baseDelayMs: 1 })).resolves.toBe('second');
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('waits while offline and starts the next attempt once back online', async () => {
    setOnline(false);
    const task = vi.fn().mockResolvedValue('done');
    const pending = runResilient(task, { timeoutMs: 1000 });
    await new Promise((r) => setTimeout(r, 10));
    expect(task).not.toHaveBeenCalled();
    setOnline(true);
    window.dispatchEvent(new Event('online'));
    await expect(pending).resolves.toBe('done');
  });

  it('does not count an offline interruption as a failed attempt', async () => {
    let calls = 0;
    const task = vi.fn((signal: AbortSignal) => {
      calls++;
      if (calls === 1) {
        // Simulate the connection dropping mid-request.
        setTimeout(() => {
          window.dispatchEvent(new Event('offline'));
          setTimeout(() => window.dispatchEvent(new Event('online')), 5);
        }, 5);
        return new Promise<string>((_r, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted'))),
        );
      }
      return Promise.resolve('after reconnect');
    });
    // attempts: 1 — only possible to succeed if the interruption is free.
    await expect(runResilient(task, { timeoutMs: 5000, attempts: 1 })).resolves.toBe(
      'after reconnect',
    );
  });

  it('stops waiting when cancelled', async () => {
    setOnline(false);
    const controller = new AbortController();
    const pending = runResilient(vi.fn(), { timeoutMs: 1000, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(CancelledError);
  });
});

describe('mapWithConcurrency', () => {
  it('keeps order and never exceeds the limit', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapWithConcurrency([30, 5, 20, 1], 2, async (ms, i) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, ms));
      active--;
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3]);
    expect(peak).toBe(2);
  });
});
