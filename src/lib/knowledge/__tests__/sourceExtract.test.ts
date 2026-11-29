import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractKnowledgeSource } from '../../../../supabase/functions/_shared/knowledge-source-extract';
const env = (name: string) =>
  ({ EXTRACT_WORKER_URL: 'https://extract.queer.guide', EXTRACT_WORKER_SECRET: 'test-only' })[name];
const source = 'https://glaad.org/reference/terms/';
afterEach(() => vi.unstubAllGlobals());
describe('internal knowledge source extraction', () => {
  it('uses the authenticated internal service with the reviewed hosts and no rendering', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({
          url: source,
          finalUrl: source,
          method: 'fetch',
          markdown: 'Publisher evidence',
        }),
      );
    vi.stubGlobal('fetch', fetcher);
    expect((await extractKnowledgeSource(source, env)).text).toBe('Publisher evidence');
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toBe('https://extract.queer.guide/extract');
    expect(options.redirect).toBe('error');
    expect(JSON.parse(options.body)).toMatchObject({
      render: false,
      crawl: false,
      allowedHosts: expect.arrayContaining(['glaad.org']),
    });
  });
  it('refuses to send its secret to a different extractor', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(
      extractKnowledgeSource(source, (name) =>
        name === 'EXTRACT_WORKER_URL' ? 'https://other.example' : 'test-only',
      ),
    ).rejects.toThrow('Invalid internal');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('makes one bounded render attempt after static extraction fails', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unavailable', { status: 502 }))
      .mockResolvedValueOnce(
        Response.json({
          url: source,
          finalUrl: source,
          method: 'render',
          markdown: 'Publisher evidence',
        }),
      );
    vi.stubGlobal('fetch', fetcher);
    expect((await extractKnowledgeSource(source, env)).method).toBe(
      'Internal rendered main-content extraction',
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ render: true });
  });
  it.each([
    { url: 'https://other.example/', finalUrl: source, method: 'fetch', markdown: 'Evidence' },
    { url: source, finalUrl: 'https://other.example/', method: 'fetch', markdown: 'Evidence' },
    { url: source, finalUrl: source, method: 'render', markdown: 'Evidence' },
  ])('refuses a mismatched extraction receipt', async (value) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
    await expect(extractKnowledgeSource(source, env)).rejects.toThrow();
  });
});
