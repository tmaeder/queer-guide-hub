import { describe, it, expect, vi } from 'vitest';
vi.mock('@cloudflare/puppeteer', () => ({ default: { launch: vi.fn() } }));
import puppeteer from '@cloudflare/puppeteer';
import { renderHtml } from '../src/render';

interface InterceptedRequest {
  isNavigationRequest(): boolean;
  url(): string;
  abort(): Promise<void>;
  continue(): Promise<void>;
}
type RenderBrowser = Awaited<ReturnType<typeof puppeteer.launch>>;

describe('reviewed publisher browser navigation', () => {
  it('permits reviewed navigation and waits for readable content without waiting on advertising', async () => {
    let handler: (request: InterceptedRequest) => void = () => {};
    const proceed = vi.fn().mockResolvedValue(undefined),
      abort = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const page = {
      setRequestInterception: vi.fn().mockResolvedValue(undefined),
      on: vi.fn((_event: string, callback: typeof handler) => {
        handler = callback;
      }),
      goto: vi.fn(async () => {
        handler({
          isNavigationRequest: () => true,
          url: () => 'https://publisher.example/article',
          abort,
          continue: proceed,
        });
        return { ok: () => true };
      }),
      waitForFunction: vi.fn().mockResolvedValue(undefined),
      content: async () => '<main>Readable publisher evidence.</main>',
      url: () => 'https://publisher.example/article',
      close: vi.fn().mockResolvedValue(undefined),
    };
    vi.mocked(puppeteer.launch).mockResolvedValue({ newPage: async () => page, close } as unknown as RenderBrowser);
    expect(
      (await renderHtml({} as Fetcher, 'https://publisher.example/article', ['publisher.example']))
        .html,
    ).toContain('Readable publisher evidence');
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(abort).not.toHaveBeenCalled();
    expect(page.goto).toHaveBeenCalledWith(
      'https://publisher.example/article',
      expect.objectContaining({ waitUntil: 'domcontentloaded' }),
    );
    expect(page.waitForFunction).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it.each(['https://unreviewed.example/', 'http://publisher.example/', 'https://127.0.0.1/'])(
    'aborts unreviewed navigation %s',
    async (destination) => {
      let handler: (request: InterceptedRequest) => void = () => {};
      const abort = vi.fn().mockResolvedValue(undefined),
        proceed = vi.fn().mockResolvedValue(undefined);
      const close = vi.fn().mockResolvedValue(undefined);
      const page = {
        setRequestInterception: vi.fn().mockResolvedValue(undefined),
        on: vi.fn((_event: string, callback: typeof handler) => {
          handler = callback;
        }),
        goto: vi.fn(async () => {
          handler({
            isNavigationRequest: () => true,
            url: () => destination,
            abort,
            continue: proceed,
          });
          throw new Error('Navigation aborted');
        }),
      };
      vi.mocked(puppeteer.launch).mockResolvedValue({ newPage: async () => page, close } as unknown as RenderBrowser);
      await expect(
        renderHtml({} as Fetcher, 'https://publisher.example/', ['publisher.example']),
      ).rejects.toThrow();
      expect(abort).toHaveBeenCalledTimes(1);
      expect(proceed).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(1);
    },
  );
});
