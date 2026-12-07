import { describe, expect, it } from 'vitest';
import { onRequestPost } from '../share-target';

async function post(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set('files', new File(['x'], 'flyer.jpg', { type: 'image/jpeg' }));
  // jsdom's Request cannot parse a multipart body, so hand the parsed form over.
  const request = { url: 'https://queer.guide/share-target', formData: async () => form };
  return onRequestPost({ request } as unknown as Parameters<typeof onRequestPost>[0]);
}

describe('POST /share-target fallback', () => {
  it('303s to the GET share page with the text fields only', async () => {
    const res = await post({ title: 'Pride', url: 'https://x.com/e', ignored: 'nope' });
    expect(res.status).toBe(303);
    const location = new URL(res.headers.get('Location')!);
    expect(location.pathname).toBe('/share-target');
    expect(Object.fromEntries(location.searchParams)).toEqual({
      title: 'Pride',
      url: 'https://x.com/e',
    });
  });
});
