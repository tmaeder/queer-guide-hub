import { parse } from 'tldts';
export { pageLabel } from '../../src/lib/analyticsPageLabel';
import { syntheticTrafficReason } from '../../workers/search-proxy/src/syntheticTraffic';
import { isBotUserAgent } from './botUa';
import type { Env } from './sitemap';

// Older, unmarked Lighthouse CI runs emulate regular Chrome. Only match
// their exact profiles on GitHub Actions / Azure runner networks.
const auditProfiles = new Set([
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
]);

export function pageLoadDevice(request: Request, path: string, response: Response) {
  if (
    request.method !== 'GET' ||
    response.status !== 200 ||
    !/^text\/html\b/i.test(response.headers.get('content-type') ?? '') ||
    request.headers.get('sec-fetch-dest') !== 'document' ||
    request.headers.get('sec-fetch-mode') !== 'navigate'
  )
    return null;
  return publicViewDevice(request, path);
}

export function publicViewDevice(request: Request, path: string) {
  const headers = request.headers;
  const ua = headers.get('user-agent') ?? '';
  const cf = (
    request as Request & {
      cf?: {
        asn?: number;
        botManagement?: { verifiedBot?: boolean; score?: number; detectionIds?: number[] };
      };
    }
  ).cf;
  const bot = cf?.botManagement;
  if (
    new URL(request.url).hostname !== 'queer.guide' ||
    /^(1|yes)$/i.test(headers.get('dnt') ?? '') ||
    /^\/admin(?:\/|$)/i.test(path) ||
    /prefetch|prerender/i.test(
      [headers.get('purpose'), headers.get('sec-purpose'), headers.get('x-moz')].join(' '),
    ) ||
    bot?.verifiedBot ||
    /QGAxeScanner\//i.test(ua) ||
    ((cf?.asn === 8075 || cf?.asn === 36459) && auditProfiles.has(ua)) ||
    (bot?.detectionIds?.length && bot.score && bot.score < 30) ||
    syntheticTrafficReason(request) ||
    isBotUserAgent(ua) ||
    /selenium|webdriver|phantomjs|headless|cypress|webpagetest|synthetic|monitoring|bot\b/i.test(ua)
  )
    return null;

  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobi/i.test(ua))) return 'tablet';
  return /Mobi|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop';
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
  source = trafficSource(headers.get('referer')),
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
          p_source: source,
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
