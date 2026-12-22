import { timingSafeEqual } from '../../_shared/timing-safe';

interface PreviewImage {
  transform(options: { width: number; height: number; fit: 'scale-down' }): PreviewImage;
  draw(overlay: PreviewImage, options: { left: number; bottom: number; opacity: number }): PreviewImage;
  output(options: { format: 'image/webp'; quality: number; anim: false }): Promise<{ response(): Response }>;
}

export interface PhotoPreviewBinding {
  input(image: ReadableStream): PreviewImage;
  text(value: string, options: { font: { url: string }; size: number; color: string }): PreviewImage;
}

interface PrivateEnv {
  PRIVATE_PREVIEWS?: PhotoPreviewBinding;
  PRIVATE_IMAGES?: R2Bucket;
  ADMIN_SECRET?: string;
  ALLOWED_ORIGINS?: string;
}
const headers = {
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'Referrer-Policy': 'no-referrer',
};
// The binding rejects a text overlay without a font ("Invalid text overlay:
// missing field `font`"), so point it at the site's own self-hosted face.
const WATERMARK_TEXT = {
  font: { url: 'https://queer.guide/fonts/space-grotesk/space-grotesk-latin-wght-normal.woff2' },
  size: 20,
  color: '#ffffff',
};
const KEY =
  /^(user-photos|trip-photos|trip-documents|dam-private|personality-attachments|mailbox-attachments)\/[a-f0-9-]{36}$/;

export async function handlePrivateImage(
  req: Request,
  env: PrivateEnv,
  key: string,
  management: boolean,
): Promise<Response> {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((value) => value.trim());
  const responseHeaders = {
    ...headers,
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : '',
    Vary: 'Origin',
  };
  const reply = (status: number) => new Response(null, { status, headers: responseHeaders });
  if (!KEY.test(key)) return reply(400);
  if (!env.PRIVATE_IMAGES || !env.ADMIN_SECRET) return reply(503);
  let preview = false;
  if (management) {
    if (!timingSafeEqual(req.headers.get('X-Admin-Secret'), env.ADMIN_SECRET)) return reply(401);
    if (req.method === 'DELETE') {
      await env.PRIVATE_IMAGES.delete(key);
      return reply(204);
    }
    if (req.method === 'PUT') {
      const type = req.headers.get('Content-Type') || '';
      const length = Number(req.headers.get('Content-Length'));
      // application/octet-stream = an end-to-end encrypted chat photo (src/lib/e2ee).
      if (!/^(image\/(jpeg|png|webp|gif|avif|heic|heif|svg\+xml)|application\/octet-stream)$/.test(type)) return reply(415);
      if (!Number.isInteger(length) || length < 1 || length > 25 * 1024 * 1024 || !req.body)
        return reply(413);
      await env.PRIVATE_IMAGES.put(key, req.body, { httpMetadata: { contentType: type } });
      return reply(201);
    }
  } else {
    // Private bearer links must never become sources for publicly cached variants.
    if (req.headers.get('Via')?.includes('image-resizing')) return reply(403);
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405);
    const url = new URL(req.url);
    preview = url.searchParams.get('preview') === '1';
    if (preview && !key.startsWith('user-photos/')) return reply(403);
    const expires = url.searchParams.get('expires') || '';
    const signature = url.searchParams.get('signature') || '';
    const now = Math.floor(Date.now() / 1000);
    if (
      !/^\d{10}$/.test(expires) ||
      Number(expires) <= now ||
      Number(expires) > now + (preview ? 120 : 3600) ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      return reply(403);
    const hmac = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.ADMIN_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const bytes = Uint8Array.from(signature.match(/../g)!, (hex) => parseInt(hex, 16));
    const valid = await crypto.subtle.verify(
      'HMAC',
      hmac,
      bytes,
      new TextEncoder().encode(`${preview ? 'private-image-preview' : 'private-image'}\n${key}\n${expires}`),
    );
    if (!valid) return reply(403);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405);
  let object: R2Object | null;
  let body: ReadableStream | null = null;
  if (req.method === 'HEAD') object = await env.PRIVATE_IMAGES.head(key);
  else {
    const stored = await env.PRIVATE_IMAGES.get(key);
    object = stored;
    body = stored?.body ?? null;
  }
  if (!object) return reply(404);
  if (preview) {
    if (req.method === 'HEAD') {
      return new Response(null, { headers: { ...responseHeaders, 'Content-Type': 'image/webp' } });
    }
    if (!env.PRIVATE_PREVIEWS || !body) return reply(503);
    const transformer = env.PRIVATE_PREVIEWS;
    // A stream can be read once; keep the bytes so a second attempt can start over.
    const bytes = await new Response(body).arrayBuffer();
    const render = async (watermark: boolean) => {
      let image = transformer
        .input(new Response(bytes).body!)
        .transform({ width: 960, height: 960, fit: 'scale-down' });
      if (watermark) {
        image = image.draw(transformer.text('queer.guide', WATERMARK_TEXT), {
          left: 16,
          bottom: 16,
          opacity: 0.75,
        });
      }
      return (await image.output({ format: 'image/webp', quality: 72, anim: false })).response();
    };
    let response: Response | null = null;
    for (const watermark of [true, false]) {
      try {
        response = await render(watermark);
        if (response.ok) break;
        console.error('private preview failed', { key, watermark, status: response.status });
      } catch (error) {
        // The text overlay is newer than the rest of the binding; a downscaled
        // copy without it still never exposes the original.
        console.error('private preview failed', { key, watermark, error: String(error) });
        response = null;
      }
    }
    // An unavailable transformer must never send the original as a fallback.
    if (!response) return reply(503);
    if (!response.ok) return reply(502);
    return new Response(response.body, {
      headers: { ...responseHeaders, 'Content-Type': 'image/webp' },
    });
  }
  // Mail attachments come from strangers: always a download, never rendered.
  const stored = object.httpMetadata?.contentDisposition;
  const disposition = key.startsWith('mailbox-attachments/')
    ? stored?.startsWith('attachment') ? stored : 'attachment'
    : stored;
  return new Response(body, {
    headers: {
      ...responseHeaders,
      'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Content-Length': String(object.size),
      ...(disposition ? { 'Content-Disposition': disposition } : {}),
    },
  });
}
