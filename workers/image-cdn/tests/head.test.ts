import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';

const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const metadata = {
  size: bytes.length,
  etag: 'fixture',
  httpEtag: '"fixture"',
  httpMetadata: { contentType: 'image/jpeg' },
};
type Metadata = typeof metadata;
type StoredObject = Metadata & { body: ReadableStream<Uint8Array> };
type WorkerEnv = Parameters<typeof worker.fetch>[1];
// Minimal platform fakes: these paths use only R2 head/get and waitUntil.
const context = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as ExecutionContext;
function fixture() {
  const bucket = {
    head: vi.fn<() => Promise<Metadata | null>>(async () => metadata),
    get: vi.fn<() => Promise<StoredObject | null>>(async () => ({
      ...metadata,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
    })),
    put: vi.fn(),
  };
  const env = {
    IMAGES: bucket,
    ALLOWED_ORIGINS: 'https://queer.guide',
    THUMB_WIDTH: '400',
    THUMB_QUALITY: '80',
  } as WorkerEnv;
  const request = (method: string, path = 'event-images/fixture.jpg') =>
    new Request(`https://img.queer.guide/${path}`, {
      method,
      headers: { Origin: 'https://queer.guide' },
    });
  return { bucket, env, request };
}
afterEach(() => vi.restoreAllMocks());

describe('image CDN HEAD requests', () => {
  it('reports source-format capability without reading image storage or caching deployment health', async () => {
    const { bucket, env, request } = fixture();
    const response = await worker.fetch(request('GET', '__health'), env, context);
    expect(await response.json()).toEqual({ status: 'ok', capabilities: ['pexels-webp-v3'] });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await (await worker.fetch(request('HEAD', '__health'), env, context)).text()).toBe('');
    expect(bucket.head).not.toHaveBeenCalled();
    expect(bucket.get).not.toHaveBeenCalled();
  });
  it('returns GET image metadata without opening or transferring the object body', async () => {
    const { bucket, env, request } = fixture();
    const head = await worker.fetch(request('HEAD'), env, context);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(bucket.head).toHaveBeenCalledWith('event-images/fixture.jpg');
    expect(bucket.get).not.toHaveBeenCalled();
    expect(head.headers.get('Content-Length')).toBe('4');
    expect(head.headers.get('Content-Type')).toBe('image/jpeg');
    expect(head.headers.get('ETag')).toBe('"fixture"');
    expect(head.headers.get('Access-Control-Allow-Methods')).toContain('HEAD');
    const get = await worker.fetch(request('GET'), env, context);
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes);
    for (const name of [
      'Content-Length',
      'Content-Type',
      'Cache-Control',
      'ETag',
      'Access-Control-Allow-Origin',
    ]) {
      expect(head.headers.get(name)).toBe(get.headers.get(name));
    }
  });

  it('returns a bodyless 404 for a missing image instead of a false method failure', async () => {
    const { bucket, env, request } = fixture();
    bucket.head.mockResolvedValue(null);
    const response = await worker.fetch(request('HEAD'), env, context);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(bucket.get).not.toHaveBeenCalled();
  });

  it('uses cached thumbnail metadata without regenerating or fetching an image', async () => {
    const { bucket, env, request } = fixture();
    const network = vi.spyOn(globalThis, 'fetch');
    const response = await worker.fetch(
      request('HEAD', 'thumb/event-images/fixture.jpg'),
      env,
      context,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    expect(response.headers.get('X-Thumb')).toBe('cached');
    expect(bucket.head).toHaveBeenCalledWith('thumb/event-images/fixture.jpg');
    expect(bucket.get).not.toHaveBeenCalled();
    expect(bucket.put).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('strips the uncached SVG thumbnail body while retaining GET metadata', async () => {
    const { bucket, env, request } = fixture();
    const cancelled = vi.fn();
    bucket.head.mockResolvedValueOnce(metadata).mockResolvedValueOnce(null);
    bucket.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...metadata,
        httpMetadata: { contentType: 'image/svg+xml' },
        body: new ReadableStream({ cancel: cancelled }),
      });
    const response = await worker.fetch(request('HEAD', 'thumb/fixture.svg'), env, context);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml');
    expect(await response.text()).toBe('');
    expect(cancelled).toHaveBeenCalledOnce();
    expect(bucket.put).not.toHaveBeenCalled();
  });

  it('keeps upload authentication and unsupported methods intact', async () => {
    const { bucket, env, request } = fixture();
    expect((await worker.fetch(request('PUT', 'upload/fixture.jpg'), env, context)).status).toBe(
      401,
    );
    expect((await worker.fetch(request('DELETE'), env, context)).status).toBe(405);
    expect(bucket.head).not.toHaveBeenCalled();
    expect(bucket.get).not.toHaveBeenCalled();
  });
});

describe('image CDN deletion', () => {
  it('replaces erased remote bytes with a source-free revocation marker', async () => {
    const { bucket, env } = fixture();
    const remove = vi.fn().mockResolvedValue(undefined);
    Object.assign(bucket, { delete: remove });
    env.ADMIN_SECRET = 'test-admin-secret';
    const key = `remote/${'a'.repeat(64)}`;
    const response = await worker.fetch(
      new Request(`https://img.queer.guide/upload/${key}`, {
        method: 'DELETE',
        headers: { 'X-Admin-Secret': 'test-admin-secret' },
      }),
      env,
      context,
    );
    expect(response.status).toBe(204);
    expect(bucket.put).toHaveBeenCalledWith(key, new Uint8Array(), {
      customMetadata: { revoked: 'true' },
    });
    expect(remove).toHaveBeenCalledWith(`thumb/${key}`);
  });
  it('never serves revoked originals or previously cached remote thumbnails', async () => {
    const { bucket, env, request } = fixture();
    const revoked = { ...metadata, customMetadata: { revoked: 'true' } };
    bucket.head.mockResolvedValue(revoked);
    bucket.get.mockImplementation(async () => ({ ...revoked, body: new Blob([bytes]).stream() }));
    for (const method of ['GET', 'HEAD']) {
      for (const path of [`remote/${'a'.repeat(64)}`, `thumb/remote/${'a'.repeat(64)}`]) {
        const response = await worker.fetch(request(method, path), env, context);
        expect(response.status).toBe(404);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.text()).toBe('');
      }
    }
  });
  it.each(['remote', 'upload'])(
    'removes %s thumbnail bytes generated after deletion won the race',
    async (kind) => {
      const { bucket, env, request } = fixture();
      const key = kind === 'remote' ? `remote/${'b'.repeat(64)}` : 'cms-media-owner/abcdef.webp',
        thumb = `thumb/${key}`;
      let deleted = false;
      const revoked = { ...metadata, customMetadata: { revoked: 'true' } };
      const remove = vi.fn().mockResolvedValue(undefined);
      Object.assign(bucket, { delete: remove });
      bucket.head.mockImplementation(async () =>
        deleted ? (kind === 'remote' ? revoked : null) : metadata,
      );
      bucket.get
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...metadata, body: new Blob([bytes]).stream() });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          deleted = true;
          await remove(thumb);
          return new Response(bytes);
        }),
      );
      try {
        const response = await worker.fetch(request('GET', thumb), env, context);
        expect(response.status).toBe(404);
        expect(bucket.put).toHaveBeenCalledWith(thumb, expect.any(ArrayBuffer), expect.anything());
        expect(remove).toHaveBeenCalledTimes(2);
        expect(remove.mock.invocationCallOrder[1]).toBeGreaterThan(
          bucket.put.mock.invocationCallOrder[0],
        );
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
  it.each(['GET', 'HEAD'])('rejects orphaned ordinary thumbnails on %s', async (method) => {
    const { bucket, env, request } = fixture();
    bucket.head.mockResolvedValue(null);
    const response = await worker.fetch(
      request(method, 'thumb/cms-media-owner/abcdef.webp'),
      env,
      context,
    );
    expect(response.status).toBe(404);
    expect(bucket.get).not.toHaveBeenCalled();
  });
  it('checks revocation again when original GET follows an earlier source HEAD', async () => {
    const { bucket, env, request } = fixture();
    const key = `remote/${'c'.repeat(64)}`;
    bucket.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...metadata,
        customMetadata: { revoked: 'true' },
        body: new Blob([bytes]).stream(),
      } as StoredObject);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    try {
      const response = await worker.fetch(request('GET', `thumb/${key}`), env, context);
      expect(response.status).toBe(404);
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('rejects deletion without the admin credential', async () => {
    const { env, request } = fixture();
    const response = await worker.fetch(
      request('DELETE', 'upload/cms-media-user/abc.webp'),
      env,
      context,
    );
    expect(response.status).toBe(401);
  });
  it('deletes both the original and its thumbnail after authorization', async () => {
    const { bucket, env } = fixture();
    const remove = vi.fn().mockResolvedValue(undefined);
    Object.assign(bucket, { delete: remove });
    env.ADMIN_SECRET = 'test-admin-secret';
    const response = await worker.fetch(
      new Request('https://img.queer.guide/upload/cms-media-user/abc.webp', {
        method: 'DELETE',
        headers: { 'X-Admin-Secret': 'test-admin-secret' },
      }),
      env,
      context,
    );
    expect(response.status).toBe(204);
    expect(remove).toHaveBeenCalledWith([
      'cms-media-user/abc.webp',
      'thumb/cms-media-user/abc.webp',
    ]);
  });
});

describe('revocable resized images', () => {
  const path = 'resize/width=320,quality=80,format=auto/cms-media-owner/abcdef.webp';
  it('checks R2 existence before reading a cached transformation', async () => {
    const { bucket, env, request } = fixture();
    const network = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(bytes, { headers: { ETag: '"variant"' } }));
    const response = await worker.fetch(request('GET', path), env, context);
    expect(response.status).toBe(200);
    expect(bucket.head).toHaveBeenCalledWith('cms-media-owner/abcdef.webp');
    expect(network).toHaveBeenCalledWith(
      'https://img-origin.queer.guide/cms-media-owner/abcdef.webp',
      expect.objectContaining({ cf: { image: { width: 320, quality: 80, format: undefined } } }),
    );
    expect(response.headers.get('Cache-Control')).toContain('max-age=0, must-revalidate');
  });
  it('does not serve retained transformation bytes after the R2 origin is deleted', async () => {
    const { bucket, env, request } = fixture();
    bucket.head.mockResolvedValue(null);
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes));
    expect((await worker.fetch(request('GET', path), env, context)).status).toBe(404);
    expect(network).not.toHaveBeenCalled();
  });
  it('revalidates browser bytes only while the original still exists', async () => {
    const { bucket, env } = fixture();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(bytes, { headers: { ETag: '"variant"' } }),
    );
    const req = new Request('https://img.queer.guide/' + path, {
      headers: { 'If-None-Match': '"variant"' },
    });
    expect((await worker.fetch(req, env, context)).status).toBe(304);
    bucket.head.mockResolvedValue(null);
    expect((await worker.fetch(req, env, context)).status).toBe(404);
  });
  it('returns a controlled image failure when transformation fetch fails', async () => {
    const { env, request } = fixture();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network unavailable'));
    expect((await worker.fetch(request('GET', path), env, context)).status).toBe(502);
  });
  it('checks the archived R2 master before transforming a legacy Storage alias', async () => {
    const { bucket, env, request } = fixture();
    const source =
      'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/avatars/user/photo.webp';
    const token = btoa(source).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const key =
      'remote/' +
      [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes));
    const legacy = 'resize/width=64,quality=75,format=auto/r/' + token;
    expect((await worker.fetch(request('GET', legacy), env, context)).status).toBe(200);
    expect(bucket.head).toHaveBeenCalledWith(key);
    expect(network.mock.calls[0][0]).toBe('https://img-origin.queer.guide/' + key);
    bucket.head.mockResolvedValue({ ...metadata, customMetadata: { revoked: 'true' } } as Metadata);
    network.mockClear();
    for (const method of ['GET', 'HEAD']) {
      const denied = await worker.fetch(request(method, legacy), env, context);
      expect(denied.status).toBe(404);
      expect(denied.headers.get('Cache-Control')).toContain('must-revalidate');
    }
    expect(network).not.toHaveBeenCalled();
  });
  it.each([
    'https://merchant.example/photo.webp',
    'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/sign/private/photo.webp?token=private',
  ])('rejects unsupported legacy resize sources: %s', async (source) => {
    const { bucket, env, request } = fixture();
    const token = btoa(source).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(
      (await worker.fetch(request('GET', 'resize/width=64/r/' + token), env, context)).status,
    ).toBe(400);
    expect(bucket.head).not.toHaveBeenCalled();
  });
  it('rejects invalid transformations before reading storage', async () => {
    const { bucket, env, request } = fixture();
    expect(
      (await worker.fetch(request('GET', path.replace('width=320', 'width=999999')), env, context))
        .status,
    ).toBe(400);
    expect(bucket.head).not.toHaveBeenCalled();
  });
});
