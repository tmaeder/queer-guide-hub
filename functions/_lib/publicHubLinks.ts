import { buildHubLinksHtml, hasHubLinks } from './hubLinks';
import { withEdgeCache, type Env } from './sitemap';
import { isDirectorySensitivePath } from './directoryVisibility';

type Context = {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
};

export async function buildPublicHubLinksHtml(
  context: Context,
  pathname: string,
  buildKey: string | null,
): Promise<string> {
  if (!hasHubLinks(pathname)) return '';
  if (isDirectorySensitivePath(pathname)) return buildHubLinksHtml(context.env, pathname);
  const request = new Request(new URL(`/__public-hub-links${pathname}`, context.request.url));
  const handler = withEdgeCache(
    async () => {
      const html = await buildHubLinksHtml(context.env, pathname);
      return html
        ? new Response(html, {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'public, max-age=300',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          })
        : new Response(null, { status: 204 });
    },
    `public-hubs-v1-${buildKey ?? 'unversioned'}`,
  );
  try {
    return await (
      await handler({
        request,
        env: context.env,
        waitUntil: (promise) => context.waitUntil(promise),
      })
    ).text();
  } catch (error) {
    console.warn(`[hubLinks] cache unavailable for ${pathname}: ${String(error)}`);
    return buildHubLinksHtml(context.env, pathname);
  }
}
