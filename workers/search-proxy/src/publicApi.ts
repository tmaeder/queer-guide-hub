import { json } from './util';
import { publicPages } from '../../../functions/api/v1/pages';
import openApi from '../../../public/openapi.json';

/** Both hostnames use the same anonymous content handler, without an origin hop. */
export function publicApi(request: Request, cors: HeadersInit): Response | null {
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
  if (url.pathname === '/openapi.json') {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return json({ error: 'This content API is read-only', code: 'method_not_allowed' }, 405, {
        ...headers,
        Allow: 'GET, HEAD, OPTIONS',
      });
    }
    const response = json(openApi, 200, headers);
    return request.method === 'HEAD' ? new Response(null, response) : response;
  }
  if (!/^\/api\/v1\/pages(?:\/[^/]+)?\/?$/.test(url.pathname)) return null;
  const response = publicPages(request);
  const responseHeaders = new Headers(response.headers);
  new Headers(headers).forEach((value, name) => responseHeaders.set(name, value));
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
