import { json } from './util';

/** Public API alias only; never proxy member routes or forward credentials. */
export async function publicApi(request: Request, cors: HeadersInit): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.hostname !== 'api.queer.guide') return null;
  const headers = {
    ...cors,
    'Cache-Control': 'no-store',
    Link: '<https://queer.guide/docs>; rel="service-doc", <https://queer.guide/openapi.json>; rel="service-desc"',
  };
  if (url.pathname === '/' && ['GET', 'HEAD'].includes(request.method)) {
    const response = json(
      {
        name: 'Queer Guide public API',
        docs: 'https://queer.guide/docs',
        openapi: 'https://api.queer.guide/openapi.json',
        pages: 'https://api.queer.guide/api/v1/pages',
        search: 'https://api.queer.guide/search',
        mcp: 'https://mcp.queer.guide/mcp',
      },
      200,
      headers,
    );
    return request.method === 'HEAD' ? new Response(null, response) : response;
  }
  if (url.pathname !== '/openapi.json' && !/^\/api\/v1\/pages(?:\/[^/]+)?\/?$/.test(url.pathname))
    return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return json({ error: 'This content API is read-only', code: 'method_not_allowed' }, 405, {
      ...headers,
      Allow: 'GET, HEAD, OPTIONS',
    });
  }
  try {
    const upstream = await fetch('https://queer.guide' + url.pathname + url.search, {
      method: request.method,
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
      await upstream.body?.cancel();
      return json(
        { error: 'Public content service is unavailable', code: 'upstream_error' },
        502,
        headers,
      );
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch {
    return json(
      { error: 'Public content service is unavailable', code: 'upstream_error' },
      502,
      headers,
    );
  }
}
