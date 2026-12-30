import { parse } from 'tldts';
import routes from './appRoutes.json';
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

const staticPages = new Set(routes.paths.filter((path) => !/[:*]/.test(path)));

// Only resolved, public detail pages may retain their slug. Never store handles,
// share tokens, search strings, or arbitrary user-supplied paths.
export function pageLabel(path: string, publicDetail = false) {
  if (staticPages.has(path)) return path;
  if (publicDetail && /^\/[a-z-]+(?:\/[a-z-]+)?\/[a-z0-9_-]{1,180}$/i.test(path)) return path;
  if (path.startsWith('/@')) return '/@handle';
  const section = '/' + path.split('/')[1];
  return staticPages.has(section) ? section + '/*' : 'Other routes';
}

export function trafficSource(referrer: string | null) {
  if (!referrer) return 'Direct / unknown';
  try {
    const url = new URL(referrer);
    if (!['http:', 'https:'].includes(url.protocol)) return 'Other';
    const { domain, isIcann } = parse(url.hostname);
    if (!isIcann) return 'Other';
    if (domain === 'queer.guide') return 'Internal';
    return domain ?? 'Other';
  } catch {
    return 'Other';
  }
}

function browserFamily(ua: string) {
  if (/Edg(e|A|iOS)?\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/Chrome|CriOS/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  return 'Other';
}

export async function recordPageLoad(
  env: Env,
  device: string,
  country: unknown,
  page: string,
  headers: Headers,
) {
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
          p_page: page,
          p_source: trafficSource(headers.get('referer')),
          p_browser: browserFamily(headers.get('user-agent') ?? ''),
          p_country: typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : 'XX',
        }),
      },
    );
    if (!response.ok) console.warn('Page load counter rejected', response.status);
  } catch {
    console.warn('Page load counter unavailable');
  }
}
