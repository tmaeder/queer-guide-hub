import { describe, expect, it } from 'vitest';
import { indexNowKeyResponse } from './indexNow';

const key = '0123456789abcdef0123456789abcdef';

describe('IndexNow ownership proof', () => {
  it('serves only the configured verification path as plain text without indexing it', async () => {
    const response = indexNowKeyResponse(new Request(`https://queer.guide/${key}.txt`), key)!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(key);
    expect(response.headers.get('Content-Type')).toContain('text/plain');
    expect(response.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(indexNowKeyResponse(new Request('https://queer.guide/other.txt'), key)).toBeNull();
    expect(
      indexNowKeyResponse(new Request(`https://queer.guide/folder/${key}.txt`), key),
    ).toBeNull();
  });

  it('fails closed for missing or malformed configuration', () => {
    expect(
      indexNowKeyResponse(new Request('https://queer.guide/undefined.txt'), undefined),
    ).toBeNull();
    expect(
      indexNowKeyResponse(new Request('https://queer.guide/invalid.txt'), 'invalid'),
    ).toBeNull();
  });

  it('allows HEAD without exposing a body and rejects writes', async () => {
    const request = (method: string) => new Request(`https://queer.guide/${key}.txt`, { method });
    expect(await indexNowKeyResponse(request('HEAD'), key)!.text()).toBe('');
    expect(indexNowKeyResponse(request('POST'), key)!.status).toBe(405);
  });
});
