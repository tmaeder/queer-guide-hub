import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { toast, fileError } = vi.hoisted(() => ({ toast: vi.fn(), fileError: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ toast }));
vi.mock('@/i18n', () => ({ default: { t: (_key: string, fallback: string) => fallback } }));
vi.mock('@/utils/autoFileError', () => ({ fileError }));

const listeners = new Map<string, EventListenerOrEventListenerObject>();

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  listeners.clear();
  vi.spyOn(Date, 'now').mockReturnValue(20_000);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
    listeners.set(type, listener);
  });
  const { installGlobalErrorSurfacing } = await import('../globalErrorSurfacing');
  installGlobalErrorSurfacing();
});
afterEach(() => vi.restoreAllMocks());

function reject(reason: unknown) {
  const event = new Event('unhandledrejection');
  Object.defineProperty(event, 'reason', { value: reason });
  const listener = listeners.get('unhandledrejection');
  if (typeof listener !== 'function') throw new Error('Rejection listener not installed');
  listener(event);
}

describe('global error notifications', () => {
  it('does not toast or file an issue for a navigation cancellation', () => {
    reject(new DOMException('signal is aborted without reason', 'AbortError'));
    expect(toast).not.toHaveBeenCalled();
    expect(fileError).not.toHaveBeenCalled();
  });

  it.each([
    new TypeError('Failed to fetch'),
    new DOMException('Request timed out', 'TimeoutError'),
    new Error('AbortError while saving the record'),
  ])('still surfaces a genuine failure: %s', (error) => {
    reject(error);
    expect(toast).toHaveBeenCalledOnce();
    expect(fileError).toHaveBeenCalledWith(
      expect.objectContaining({ error: { name: error.name, message: error.message } }),
    );
  });

  it('does not let cancellation suppress the next genuine failure', () => {
    reject(new DOMException('signal is aborted without reason', 'AbortError'));
    reject(new TypeError('Failed to fetch'));
    expect(toast).toHaveBeenCalledOnce();
    expect(fileError).toHaveBeenCalledOnce();
  });
});
