/**
 * queer-guide extract worker — self-hosted deepcrawl extraction service.
 *
 *   POST /extract  { url, render?:bool, crawl?:bool }
 *     → { url, finalUrl, markdown, meta, jsonLd, microdata?, links?, method, charCount }
 *   GET  /health   → { ok: true }
 *
 * Internal-only (X-Internal-Secret). Static path: fetch → cheerio main-content →
 * markdown. render:true uses Cloudflare Browser Rendering (the [browser] binding);
 * it 501s only if that binding isn't provisioned. See src/deepcrawl/VENDORED.md.
 */
import { cleanHtml } from './clean';
import { hasInternalSecret } from './auth';
import { assertPublicHttpUrl, UnsafeUrlError } from './ssrf';
import { renderHtml } from './render';
import { decodeBytes } from './decodeCharset';

interface Env {
  INTERNAL_SECRET?: string;
  MAX_HTML_BYTES?: string;
  FETCH_TIMEOUT_MS?: string;
  // Cloudflare Browser Rendering binding (Phase 4). Present only once the
  // [browser] binding is added in wrangler.toml; render:true 501s without it.
  BROWSER?: Fetcher;
}

// Realistic desktop Chrome UA — the bot UA was served degraded/blocked pages by
// many event & venue sites, the most common scan targets. Won't defeat hard bot
// walls (those still fail and surface a clean error to the caller).
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function fetchHtml(
  u: URL,
  maxBytes: number,
  timeoutMs: number,
  raw = false,
  allowedHosts?: string[],
): Promise<{ html: string; finalUrl: string }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort('timeout'), timeoutMs);
  try {
    let current = u;
    for (let hop = 0; hop < 4; hop++) {
      assertAllowedHost(current, allowedHosts);
      const res = await fetch(current.toString(), {
        signal: ctrl.signal,
        redirect: allowedHosts ? 'manual' : 'follow',
        headers: {
          'user-agent': UA,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en;q=0.9,de;q=0.8',
          ...(raw && u.hostname === 'r.jina.ai' ? { 'X-Return-Format': 'html' } : {}),
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel();
        if (!location) throw new Error('redirect has no destination');
        current = assertPublicHttpUrl(new URL(location, current).href);
        continue;
      }
      if (!res.ok) throw new Error(`upstream ${res.status}`);
      const ct = res.headers.get('content-type') ?? '';
      if (
        !/text\/html|application\/xhtml|application\/(?:xml|rss\+xml|atom\+xml)|text\/plain/i.test(
          ct,
        )
      ) {
        throw new Error(`unsupported content-type: ${ct}`);
      }
      // Re-validate the post-redirect host against the SSRF guard.
      const finalUrl = res.url || current.toString();
      assertPublicHttpUrl(finalUrl);
      assertAllowedHost(new URL(finalUrl), allowedHosts);
      const reader = res.body?.getReader();
      if (!reader) throw new Error('empty source response');
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > maxBytes) throw new Error(`html too large: ${bytes}`);
          chunks.push(part.value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const buf = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) {
        buf.set(chunk, offset);
        offset += chunk.byteLength;
      }
      // Honour the declared charset — Latin-1 pages (queer.de) otherwise become U+FFFD.
      return { html: decodeBytes(new Uint8Array(buf), ct).text, finalUrl };
    }
    throw new Error('too many source redirects');
  } finally {
    clearTimeout(t);
  }
}

function assertAllowedHost(url: URL, allowedHosts?: string[]) {
  if (
    allowedHosts &&
    (url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !allowedHosts.includes(url.hostname))
  )
    throw new UnsafeUrlError('source host is outside the reviewed boundary');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/health') {
      return json({ ok: true });
    }

    if (req.method !== 'POST' || url.pathname !== '/extract') {
      return json({ error: 'not found' }, 404);
    }

    if (!hasInternalSecret(req, env.INTERNAL_SECRET)) {
      return json({ error: 'unauthorized' }, 401);
    }

    let body: {
      url?: string;
      render?: boolean;
      crawl?: boolean;
      raw?: boolean;
      allowedHosts?: string[];
    };
    try {
      body = await req.json();
    } catch {
      return json({ error: 'invalid json' }, 400);
    }
    if (!body.url || typeof body.url !== 'string') {
      return json({ error: 'url required' }, 400);
    }

    let target: URL;
    try {
      target = assertPublicHttpUrl(body.url);
      if (
        body.allowedHosts !== undefined &&
        (!Array.isArray(body.allowedHosts) ||
          !body.allowedHosts.length ||
          body.allowedHosts.length > 100 ||
          body.allowedHosts.some((host) => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host)))
      )
        return json({ error: 'invalid reviewed host list' }, 400);
      assertAllowedHost(target, body.allowedHosts);
    } catch (e) {
      if (e instanceof UnsafeUrlError) return json({ error: e.message }, 400);
      throw e;
    }

    const wantRender = body.render === true;
    if (wantRender && !env.BROWSER) {
      // [browser] binding not provisioned on this deploy.
      return json({ error: 'render not enabled (no BROWSER binding)' }, 501);
    }

    const maxBytes = Number(env.MAX_HTML_BYTES ?? '3000000');
    const timeoutMs = Number(env.FETCH_TIMEOUT_MS ?? '8000');
    const method = wantRender ? 'render' : 'fetch';

    try {
      const { html, finalUrl } = wantRender
        ? await renderHtml(env.BROWSER!, target.toString(), body.allowedHosts)
        : await fetchHtml(target, maxBytes, timeoutMs, body.raw === true, body.allowedHosts);
      // Re-validate the post-redirect/navigation host against the SSRF guard.
      assertPublicHttpUrl(finalUrl);
      assertAllowedHost(new URL(finalUrl), body.allowedHosts);
      // Internal feed consumers need the original XML, including publication
      // dates and enclosures. Converting it to markdown destroys that contract.
      if (body.raw === true) {
        if (new TextEncoder().encode(html).byteLength > maxBytes)
          throw new Error('raw document exceeds byte budget');
        return json({ url: body.url, finalUrl, rawHtml: html, method });
      }
      const result = cleanHtml(html, finalUrl, { crawl: body.crawl === true });
      return json({
        url: body.url,
        finalUrl,
        markdown: result.markdown,
        meta: result.meta,
        jsonLd: result.jsonLd,
        microdata: result.microdata,
        links: body.crawl ? result.links : undefined,
        method,
        contentMethod: result.contentMethod,
        charCount: result.charCount,
      });
    } catch (e) {
      if (e instanceof UnsafeUrlError) return json({ error: e.message, method }, 400);
      return json({ error: (e as Error).message, method }, 502);
    }
  },
};
