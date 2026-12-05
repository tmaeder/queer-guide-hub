export function indexNowKeyResponse(request: Request, key: string | undefined): Response | null {
  if (!key || !/^[a-f0-9]{32}$/.test(key)) return null;
  const url = new URL(request.url);
  if (url.pathname !== `/${key}.txt`) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  return new Response(request.method === 'HEAD' ? null : key, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
