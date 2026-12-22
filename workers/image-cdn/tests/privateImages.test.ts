import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
const key = 'user-photos/12345678-1234-1234-1234-123456789abc';
const secret = 'private-image-test-secret';
const metadata = { size: 4, httpMetadata: { contentType: 'image/webp' } };
const context = { waitUntil: vi.fn() } as unknown as ExecutionContext;
function fixture() {
  const bucket = {
    head: vi.fn().mockResolvedValue(metadata),
    get: vi
      .fn()
      .mockImplementation(async () => ({ ...metadata, body: new Uint8Array([1, 2, 3, 4]) })),
    put: vi.fn(),
    delete: vi.fn(),
  };
  const env = {
    PRIVATE_IMAGES: bucket,
    ADMIN_SECRET: secret,
    ALLOWED_ORIGINS: '',
  } as unknown as Parameters<typeof worker.fetch>[1];
  return { bucket, env };
}
async function signed(expires = Math.floor(Date.now() / 1000) + 60, sourceKey = key, preview = false) {
  const hmac = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    hmac,
    new TextEncoder().encode(`${preview ? 'private-image-preview' : 'private-image'}\n${sourceKey}\n${expires}`),
  );
  const hex = [...new Uint8Array(signature)].map((v) => v.toString(16).padStart(2, '0')).join('');
  return `https://img.queer.guide/private/${sourceKey}?expires=${expires}&signature=${hex}${preview ? "&preview=1" : ""}`;
}
afterEach(() => vi.restoreAllMocks());
describe('private R2 images', () => {
  it('serves mail attachments as downloads even when stored without a disposition', async () => {
    const mailKey = 'mailbox-attachments/12345678-1234-1234-1234-123456789abc';
    const { bucket, env } = fixture();
    for (const [stored, expected] of [
      [undefined, 'attachment'],
      ['inline', 'attachment'],
      ['attachment; filename="a.pdf"', 'attachment; filename="a.pdf"'],
    ] as const) {
      const meta = { size: 4, httpMetadata: { contentType: 'application/pdf', contentDisposition: stored } };
      bucket.get.mockResolvedValueOnce({ ...meta, body: new Uint8Array([1, 2, 3, 4]) });
      const response = await worker.fetch(new Request(await signed(undefined, mailKey)), env, context);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Disposition')).toBe(expected);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    }
  });

  it('serves only watermarked preview bytes to a preview token', async () => {
    const { bucket, env } = fixture();
    const transformed = new Uint8Array([8, 9]);
    const operation = {
      transform: vi.fn().mockReturnThis(),
      draw: vi.fn().mockReturnThis(),
      output: vi.fn().mockResolvedValue({ response: () => new Response(transformed) }),
    };
    env.PRIVATE_PREVIEWS = { input: vi.fn(() => operation), text: vi.fn(() => operation) };
    const url = await signed(undefined, key, true);
    const rejected = await worker.fetch(new Request(url.replace('&preview=1', '')), env, context);
    expect(rejected.status).toBe(403);
    expect(bucket.get).not.toHaveBeenCalled();

    const response = await worker.fetch(new Request(url), env, context);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(transformed);
    expect(operation.transform).toHaveBeenCalledWith({ width: 960, height: 960, fit: 'scale-down' });
    expect(env.PRIVATE_PREVIEWS.text).toHaveBeenCalledWith(
      'queer.guide',
      expect.objectContaining({ font: { url: expect.stringMatching(/^https:\/\/queer\.guide\/fonts\/.+\.woff2$/) } }),
    );
  });

  it('falls back to an unwatermarked downscaled preview when the text overlay fails', async () => {
    const { env } = fixture();
    const transformed = new Uint8Array([7]);
    const operation = {
      transform: vi.fn().mockReturnThis(),
      draw: vi.fn().mockReturnThis(),
      output: vi.fn().mockResolvedValue({ response: () => new Response(transformed) }),
    };
    env.PRIVATE_PREVIEWS = {
      input: vi.fn(() => operation),
      text: vi.fn(() => {
        throw new Error('text unsupported');
      }),
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await worker.fetch(new Request(await signed(undefined, key, true)), env, context);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(transformed);
    expect(operation.transform).toHaveBeenCalledWith({ width: 960, height: 960, fit: 'scale-down' });
  });

  it('never serves the original when every preview attempt fails', async () => {
    const { env } = fixture();
    const operation = {
      transform: vi.fn().mockReturnThis(),
      draw: vi.fn().mockReturnThis(),
      output: vi.fn().mockRejectedValue(new Error('transform failed')),
    };
    env.PRIVATE_PREVIEWS = { input: vi.fn(() => operation), text: vi.fn(() => operation) };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await worker.fetch(new Request(await signed(undefined, key, true)), env, context);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
  });

  it('keeps originals private if preview generation is unavailable', async () => {
    const { env } = fixture();
    const response = await worker.fetch(new Request(await signed(undefined, key, true)), env, context);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
  });

  it('denies unsigned requests without reading R2', async () => {
    const { bucket, env } = fixture();
    const response = await worker.fetch(
      new Request(`https://img.queer.guide/private/${key}`),
      env,
      context,
    );
    expect(response.status).toBe(403);
    expect(bucket.get).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
  it('serves signed GET/HEAD without public caching or resizing', async () => {
    const { bucket, env } = fixture();
    const url = await signed();
    for (const method of ['GET', 'HEAD']) {
      const response = await worker.fetch(new Request(url, { method }), env, context);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/webp');
      expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
      expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
      expect((await response.arrayBuffer()).byteLength).toBe(method === 'HEAD' ? 0 : 4);
    }
    expect(bucket.get).toHaveBeenCalledWith(key);
    expect(bucket.head).toHaveBeenCalledWith(key);
  });
  it('denies expired, overly long-lived, path-tampered and signature-tampered links', async () => {
    const { bucket, env } = fixture();
    const now = Math.floor(Date.now() / 1000);
    const valid = await signed();
    for (const url of [
      await signed(now - 1),
      await signed(now + 7200),
      valid.replace('user-photos/', 'trip-photos/'),
      valid.replace(/signature=./, 'signature=x'),
    ]) {
      expect((await worker.fetch(new Request(url), env, context)).status).toBe(403);
    }
    expect(bucket.get).not.toHaveBeenCalled();
  });
  it('refuses image-resizing fetches even with a valid signed link', async () => {
    const { bucket, env } = fixture();
    const response = await worker.fetch(
      new Request(await signed(), { headers: { Via: 'image-resizing' } }),
      env,
      context,
    );
    expect(response.status).toBe(403);
    expect(bucket.get).not.toHaveBeenCalled();
  });
  it('returns 404 after deletion even with a previously valid signed URL', async () => {
    const { bucket, env } = fixture();
    bucket.get.mockResolvedValue(null);
    expect((await worker.fetch(new Request(await signed()), env, context)).status).toBe(404);
  });
  it('requires server secret for upload, deletion and internal download', async () => {
    const { bucket, env } = fixture();
    for (const method of ['PUT', 'GET', 'DELETE']) {
      expect(
        (
          await worker.fetch(
            new Request(`https://img.queer.guide/private-upload/${key}`, { method }),
            env,
            context,
          )
        ).status,
      ).toBe(401);
    }
    expect(bucket.put).not.toHaveBeenCalled();
    expect(bucket.delete).not.toHaveBeenCalled();
  });
  it('uploads and deletes only inside the private bucket', async () => {
    const { bucket, env } = fixture();
    const url = `https://img.queer.guide/private-upload/${key}`;
    const put = await worker.fetch(
      new Request(url, {
        method: 'PUT',
        headers: { 'X-Admin-Secret': secret, 'Content-Type': 'image/webp', 'Content-Length': '4' },
        body: new Uint8Array(4),
      }),
      env,
      context,
    );
    expect(put.status).toBe(201);
    expect(bucket.put).toHaveBeenCalledWith(key, expect.anything(), {
      httpMetadata: { contentType: 'image/webp' },
    });
    expect(
      (
        await worker.fetch(
          new Request(url, { method: 'DELETE', headers: { 'X-Admin-Secret': secret } }),
          env,
          context,
        )
      ).status,
    ).toBe(204);
    expect(bucket.delete).toHaveBeenCalledWith(key);
  });
});
