/**
 * Image CDN Worker — serves images and thumbnails from R2.
 *
 * Routes:
 *   GET/HEAD /{id}.{ext}      → original image or its metadata from R2
 *   GET/HEAD /thumb/{id}.{ext} → thumbnail or its metadata
 *   PUT /upload/{id}.{ext}    → upload image to R2 (requires ADMIN_SECRET)
 *   POST /upload-batch        → upload multiple images (requires ADMIN_SECRET)
 *   GET/HEAD /r/{b64url}      → pull-through mirror of an external image into R2
 *   POST /avatar/resolve      → privacy proxy: resolve via unavatar.io, cache in R2
 *                               (requires Supabase user JWT)
 */

import { handlePrivateImage } from './privateImages';
import { handleAvatarResolve } from './avatarResolve';
import { handleSocialResolve } from './socialCardResolve';
import { decodeSource, handleRemote } from './remote';
import { timingSafeEqual } from '../../_shared/timing-safe';

interface Env {
  IMAGES: R2Bucket;
  PRIVATE_IMAGES?: R2Bucket;
  ALLOWED_ORIGINS: string;
  THUMB_WIDTH: string;
  THUMB_QUALITY: string;
  ADMIN_SECRET?: string;
  SOCIAL_RESOLVE_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_JWT_SECRET?: string;
}

const CACHE_TTL = 60 * 60 * 24 * 365; // 1 year
const THUMB_PREFIX = 'thumb/';

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : '',
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Secret',
  };
}

function contentType(ext: string): string {
  const types: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    heic: 'image/heic',
  };
  return types[ext.toLowerCase()] || 'application/octet-stream';
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(req, env) });
    }

    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/+/, '');

    if (path.startsWith('private-upload/'))
      return handlePrivateImage(req, env, path.slice(15), true);
    if (path.startsWith('private/')) return handlePrivateImage(req, env, path.slice(8), false);

    // PUT /upload/{key} — single image upload
    if ((req.method === 'PUT' || req.method === 'DELETE') && path.startsWith('upload/')) {
      return handleUpload(req, env, path.replace('upload/', ''));
    }

    // POST /upload-batch — batch upload
    if (req.method === 'POST' && path === 'upload-batch') {
      return handleBatchUpload(req, env);
    }

    // POST /avatar/resolve — unavatar privacy proxy
    if (req.method === 'POST' && path === 'avatar/resolve') {
      return handleAvatarResolve(req, env, corsHeaders(req, env));
    }

    // POST /social/resolve — privacy-safe social-card resolver (server-only)
    if (req.method === 'POST' && path === 'social/resolve') {
      return handleSocialResolve(req, env, corsHeaders(req, env));
    }

    // Image probes use HEAD before requesting any bytes. Rejecting it marks
    // publicly readable assets as unreachable across all quality workers.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }

    if (path === '__health') {
      return new Response(
        req.method === 'HEAD'
          ? null
          : JSON.stringify({ status: 'ok', capabilities: ['pexels-webp-v3'] }),
        {
          headers: {
            ...corsHeaders(req, env),
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    if (path.startsWith('resize/')) {
      return serveResized(req, env, path.slice('resize/'.length));
    }

    if (path.startsWith('r/')) {
      return handleRemote(req, env.IMAGES, ctx, path.slice(2), corsHeaders(req, env));
    }

    const isThumb = path.startsWith(THUMB_PREFIX);
    const key = isThumb ? path.slice(THUMB_PREFIX.length) : path;

    if (!key || key.includes('..')) {
      return new Response(req.method === 'HEAD' ? null : 'Not found', { status: 404 });
    }

    // Try to serve from R2
    if (isThumb) {
      const source = await env.IMAGES.head(key);
      if (!source || source.customMetadata?.revoked === 'true') {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      if (req.method === 'HEAD') {
        const cached = await env.IMAGES.head(`${THUMB_PREFIX}${key}`);
        if (cached)
          return new Response(null, {
            headers: { ...imageHeaders(req, env, key, cached), 'X-Thumb': 'cached' },
          });
        // An uncached thumbnail can differ from its original. Build the same
        // representation as GET rather than reporting the original's metadata.
        const response = await serveThumb(req, env, key);
        await response.body?.cancel();
        return new Response(null, { status: response.status, headers: response.headers });
      }
      return serveThumb(req, env, key);
    }
    return serveOriginal(req, env, key);
  },
};

function imageHeaders(req: Request, env: Env, key: string, obj: R2Object): Record<string, string> {
  return {
    ...corsHeaders(req, env),
    'Content-Type': obj.httpMetadata?.contentType || contentType(key.split('.').pop() || 'jpg'),
    'Content-Length': String(obj.size),
    'Cache-Control': `public, max-age=${CACHE_TTL}, immutable`,
    ETag: obj.httpEtag,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
}

async function serveResized(req: Request, env: Env, path: string): Promise<Response> {
  const split = path.indexOf('/');
  const options = path.slice(0, split);
  let key = path.slice(split + 1);
  if (key.startsWith('r/')) {
    const source = decodeSource(key.slice(2));
    if (
      !source ||
      !/\.supabase\.(co|in)$/.test(source.hostname) ||
      !source.pathname.startsWith('/storage/v1/object/public/')
    ) {
      return new Response(null, { status: 400 });
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source.href));
    key =
      'remote/' +
      [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  const headers = {
    ...corsHeaders(req, env),
    'Cache-Control': 'public, max-age=0, must-revalidate',
    Vary: 'Accept',
  };
  if (split < 1 || !/^(?:[a-z0-9_-]+\/[a-f0-9]+\.[a-z0-9]+|remote\/[a-f0-9]{64})$/.test(key)) {
    return new Response(null, { status: 400, headers });
  }
  const transform: RequestInitCfProperties['image'] = {};
  for (const option of options.split(',')) {
    const [name, value] = option.split('=');
    if (name === 'width' || name === 'height' || name === 'quality') {
      const number = Number(value);
      if (!Number.isInteger(number) || number < 1 || number > (name === 'quality' ? 100 : 3840)) {
        return new Response(null, { status: 400, headers });
      }
      transform[name] = number;
    } else if (name === 'format') {
      const format =
        value === 'auto'
          ? req.headers.get('Accept')?.includes('image/avif')
            ? 'avif'
            : req.headers.get('Accept')?.includes('image/webp')
              ? 'webp'
              : undefined
          : value;
      if (format && !['avif', 'webp', 'jpeg', 'png'].includes(format))
        return new Response(null, { status: 400, headers });
      transform.format = format as 'avif' | 'webp' | 'jpeg' | 'png' | undefined;
    } else return new Response(null, { status: 400, headers });
  }
  // Check current R2 state even when Cloudflare retains a transformed copy.
  const original = await env.IMAGES.head(key);
  if (!original || original.customMetadata?.revoked === 'true')
    return new Response(null, { status: 404, headers });
  let image: Response;
  try {
    image = await fetch(`https://img-origin.queer.guide/${key}`, {
      headers: { Accept: req.headers.get('Accept') || '*/*' },
      cf: { image: transform },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return new Response(null, { status: 502, headers });
  }
  const responseHeaders = new Headers(image.headers);
  for (const [name, value] of Object.entries(headers)) responseHeaders.set(name, value);
  const unchanged =
    image.ok &&
    image.headers.has('ETag') &&
    req.headers.get('If-None-Match') === image.headers.get('ETag');
  if (req.method === 'HEAD' || unchanged) {
    await image.body?.cancel();
    if (unchanged) responseHeaders.delete('Content-Length');
    return new Response(null, { status: unchanged ? 304 : image.status, headers: responseHeaders });
  }
  return new Response(image.body, { status: image.status, headers: responseHeaders });
}

async function serveOriginal(req: Request, env: Env, key: string): Promise<Response> {
  if (req.method === 'HEAD') {
    const metadata = await env.IMAGES.head(key);
    if (metadata?.customMetadata?.revoked === 'true')
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return metadata
      ? new Response(null, { headers: imageHeaders(req, env, key, metadata) })
      : new Response(null, { status: 404 });
  }
  const obj = await env.IMAGES.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  if (obj.customMetadata?.revoked === 'true') {
    await obj.body.cancel();
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  return new Response(obj.body, {
    headers: imageHeaders(req, env, key, obj),
  });
}

async function serveThumb(req: Request, env: Env, key: string): Promise<Response> {
  const thumbKey = `${THUMB_PREFIX}${key}`;

  // Check if thumbnail already exists in R2
  const cached = await env.IMAGES.get(thumbKey);
  if (cached) {
    return new Response(cached.body, {
      headers: {
        ...imageHeaders(req, env, key, cached),
        'X-Thumb': 'cached',
      },
    });
  }

  // Get original to generate thumbnail
  const original = await env.IMAGES.get(key);
  if (!original) return new Response('Not found', { status: 404 });
  if (original.customMetadata?.revoked === 'true') {
    await original.body.cancel();
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const ext = key.split('.').pop() || 'jpg';
  const ct = original.httpMetadata?.contentType || contentType(ext);

  // For SVGs, just serve the original — no resize needed
  if (ct.includes('svg')) {
    return new Response(original.body, {
      headers: {
        ...corsHeaders(req, env),
        'Content-Type': ct,
        'Cache-Control': `public, max-age=${CACHE_TTL}, immutable`,
      },
    });
  }

  // Use CF Image Resizing (paid plan) — fetch the public R2 URL with cf.image options.
  // The Worker can fetch its own zone without recursion because the original path
  // (/{key}) does not match the thumb prefix, so it won't re-enter this branch.
  const width = parseInt(env.THUMB_WIDTH) || 400;
  const quality = parseInt(env.THUMB_QUALITY) || 80;
  const publicUrl = `https://img.queer.guide/${key}`;

  try {
    const resized = await fetch(publicUrl, {
      cf: { image: { width, quality, format: 'webp' as const } },
    });

    if (resized.ok) {
      const body = await resized.arrayBuffer();
      await env.IMAGES.put(thumbKey, body, { httpMetadata: { contentType: 'image/webp' } });
      const current = await env.IMAGES.head(key);
      if (!current || current.customMetadata?.revoked === 'true') {
        await env.IMAGES.delete(thumbKey);
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      return new Response(body, {
        headers: {
          ...corsHeaders(req, env),
          'Content-Type': 'image/webp',
          'Cache-Control': `public, max-age=${CACHE_TTL}, immutable`,
          'X-Thumb': 'generated',
        },
      });
    }
  } catch {
    // fall through to original
  }

  return new Response(original.body, {
    headers: {
      ...corsHeaders(req, env),
      'Content-Type': ct,
      'Cache-Control': `public, max-age=${CACHE_TTL}, immutable`,
      'X-Thumb': 'fallback',
    },
  });
}

async function handleUpload(req: Request, env: Env, key: string): Promise<Response> {
  if (!authorize(req, env)) {
    return new Response('Unauthorized', { status: 401 });
  }

  if (!key || key.includes('..')) return new Response('Invalid key', { status: 400 });
  if (req.method === 'DELETE') {
    if (/^remote\/[a-f0-9]{64}$/.test(key)) {
      // A stale origin response must not recreate an erased pull-through copy.
      await env.IMAGES.put(key, new Uint8Array(), { customMetadata: { revoked: 'true' } });
      await env.IMAGES.delete(`${THUMB_PREFIX}${key}`);
    } else await env.IMAGES.delete([key, `${THUMB_PREFIX}${key}`]);
    return new Response(null, { status: 204, headers: corsHeaders(req, env) });
  }

  const ct = req.headers.get('Content-Type') || 'image/jpeg';
  const body = await req.arrayBuffer();

  await env.IMAGES.put(key, body, {
    httpMetadata: { contentType: ct },
  });

  return new Response(JSON.stringify({ key, size: body.byteLength }), {
    headers: { ...corsHeaders(req, env), 'Content-Type': 'application/json' },
  });
}

async function handleBatchUpload(req: Request, env: Env): Promise<Response> {
  if (!authorize(req, env)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const { items } = (await req.json()) as {
    items: Array<{ key: string; url: string }>;
  };

  if (!items || !Array.isArray(items)) {
    return new Response(JSON.stringify({ error: 'items array required' }), { status: 400 });
  }

  const results: Array<{ key: string; status: string; size?: number; error?: string }> = [];

  for (const item of items.slice(0, 20)) {
    try {
      const res = await fetch(item.url, {
        headers: { 'User-Agent': 'QueerGuide-ImageCDN/1.0' },
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        results.push({ key: item.key, status: 'failed', error: `HTTP ${res.status}` });
        continue;
      }

      const ct = res.headers.get('Content-Type') || 'image/jpeg';
      const body = await res.arrayBuffer();

      if (body.byteLength < 100) {
        results.push({ key: item.key, status: 'failed', error: 'Too small' });
        continue;
      }

      await env.IMAGES.put(item.key, body, {
        httpMetadata: { contentType: ct },
      });

      results.push({ key: item.key, status: 'ok', size: body.byteLength });
    } catch (err) {
      results.push({ key: item.key, status: 'failed', error: (err as Error).message });
    }
  }

  const ok = results.filter((r) => r.status === 'ok').length;
  return new Response(
    JSON.stringify({ processed: results.length, ok, failed: results.length - ok, results }),
    {
      headers: { ...corsHeaders(req, env), 'Content-Type': 'application/json' },
    },
  );
}

function authorize(req: Request, env: Env): boolean {
  const secret = env.ADMIN_SECRET;
  if (!secret) return false;
  const provided =
    req.headers.get('X-Admin-Secret') || req.headers.get('Authorization')?.replace('Bearer ', '');
  return timingSafeEqual(provided, secret);
}
