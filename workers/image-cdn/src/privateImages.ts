import { timingSafeEqual } from '../../_shared/timing-safe';

interface PrivateEnv {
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
    const expires = url.searchParams.get('expires') || '';
    const signature = url.searchParams.get('signature') || '';
    const now = Math.floor(Date.now() / 1000);
    if (
      !/^\d{10}$/.test(expires) ||
      Number(expires) <= now ||
      Number(expires) > now + 3600 ||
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
      new TextEncoder().encode(`private-image\n${key}\n${expires}`),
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
