import { syntheticTrafficReason } from '../../workers/search-proxy/src/syntheticTraffic';
import { isBotUserAgent } from './botUa';
import type { Env } from './sitemap';

export function pageLoadDevice(request: Request, path: string, response: Response) {
  const headers = request.headers;
  const ua = headers.get('user-agent') ?? '';
  const cf = (
    request as Request & {
      cf?: { botManagement?: { verifiedBot?: boolean; score?: number; detectionIds?: number[] } };
    }
  ).cf?.botManagement;
  if (
    request.method !== 'GET' ||
    new URL(request.url).hostname !== 'queer.guide' ||
    /^\/admin(?:\/|$)/i.test(path) ||
    response.status !== 200 ||
    !/^text\/html\b/i.test(response.headers.get('content-type') ?? '') ||
    headers.get('sec-fetch-dest') !== 'document' ||
    headers.get('sec-fetch-mode') !== 'navigate' ||
    /prefetch|prerender/i.test(
      [headers.get('purpose'), headers.get('sec-purpose'), headers.get('x-moz')].join(' '),
    ) ||
    cf?.verifiedBot ||
    (cf?.detectionIds?.length && cf.score && cf.score < 30) ||
    syntheticTrafficReason(request) ||
    isBotUserAgent(ua) ||
    /selenium|webdriver|phantomjs|headless|cypress|webpagetest|synthetic|monitoring|bot\b/i.test(ua)
  )
    return null;

  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobi/i.test(ua))) return 'tablet';
  return /Mobi|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop';
}

export async function recordPageLoad(env: Env, device: string, country: unknown) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !env.SUPABASE_URL) return;
  try {
    const response = await fetch(
      new URL('/rest/v1/rpc/record_server_page_load', env.SUPABASE_URL).href,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json',
          apikey: key,
          ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}),
        },
        body: JSON.stringify({
          p_device: device,
          p_country: typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : 'XX',
        }),
      },
    );
    if (!response.ok) console.warn('Page load counter rejected', response.status);
  } catch {
    console.warn('Page load counter unavailable');
  }
}
