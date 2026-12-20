import { afterEach, describe, expect, it, vi } from 'vitest';

describe('serviceWorkerScriptUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('returns the plain path where Trusted Types are unsupported', async () => {
    const { serviceWorkerScriptUrl } = await import('../serviceWorkerUrl');
    expect(serviceWorkerScriptUrl()).toBe('/sw.js');
  });

  it('wraps the path in a named policy that accepts only /sw.js', async () => {
    let rules: { createScriptURL: (s: string) => string } | null = null;
    const createPolicy = vi.fn((_name: string, r: { createScriptURL: (s: string) => string }) => {
      rules = r;
      return { createScriptURL: (s: string) => ({ trusted: r.createScriptURL(s) }) };
    });
    vi.stubGlobal('trustedTypes', { createPolicy });
    const { serviceWorkerScriptUrl } = await import('../serviceWorkerUrl');
    expect(serviceWorkerScriptUrl()).toEqual({ trusted: '/sw.js' });
    serviceWorkerScriptUrl();
    expect(createPolicy).toHaveBeenCalledOnce();
    expect(createPolicy.mock.calls[0][0]).toBe('qg-service-worker');
    expect(() => rules!.createScriptURL('https://evil.example/sw.js')).toThrow();
  });
});
