import { afterEach, expect, it, vi } from 'vitest';
import { pageLabel, pageLoadDevice, recordPageLoad, trafficSource } from './serverPageLoads';

const page = new Response('', { headers: { 'content-type': 'text/html; charset=utf-8' } });
const request = (headers = {}, method = 'GET', host = 'queer.guide') =>
  new Request('https://' + host + '/news', {
    method,
    headers: {
      'user-agent': 'Mozilla/5.0 Chrome/161.0 Safari/537.36',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      ...headers,
    },
  });

it('counts document loads across devices including regular Chrome 119', () => {
  expect(pageLoadDevice(request(), '/news', page)).toBe('desktop');
  expect(pageLoadDevice(request({ 'user-agent': 'Android Chrome/119 Mobile' }), '/', page)).toBe(
    'mobile',
  );
  expect(pageLoadDevice(request({ 'user-agent': 'iPad' }), '/', page)).toBe('tablet');
});
it('respects Do Not Track for full loads as well as internal views', () => {
  expect(pageLoadDevice(request({ DNT: '1' }), '/news', page)).toBeNull();
  expect(pageLoadDevice(request({ DNT: 'yes' }), '/news', page)).toBeNull();
  expect(pageLoadDevice(request({ DNT: '0' }), '/news', page)).toBe('desktop');
});
it.each([
  'QueerGuideE2E/1',
  'HeadlessChrome/155',
  'ExaSearchBot/1',
  'Googlebot',
  'Playwright',
  'Chrome-Lighthouse',
  'QGAxeScanner/1.0 (a11y-audit)',
  'curl/8',
  'facebookexternalhit',
])('drops %s', (ua) => {
  expect(pageLoadDevice(request({ 'user-agent': ua }), '/', page)).toBeNull();
});
it('drops automated requests, previews, admin, errors and non-documents', () => {
  for (const req of [
    request({ 'x-qg-synthetic': 'smoke' }),
    request({ 'sec-purpose': 'prefetch;prerender' }),
    request({ 'sec-fetch-dest': 'iframe' }),
    request({ 'sec-fetch-mode': 'cors' }),
    request({}, 'HEAD'),
    request({}, 'GET', 'preview.pages.dev'),
    Object.assign(request(), { cf: { botManagement: { score: 8, detectionIds: [123] } } }),
    Object.assign(request(), { cf: { botManagement: { verifiedBot: true } } }),
  ])
    expect(pageLoadDevice(req, '/', page)).toBeNull();
  for (const path of ['/admin', '/admin/analytics'])
    expect(pageLoadDevice(request(), path, page)).toBeNull();
  for (const res of [
    Response.json({}),
    new Response('', { status: 404, headers: page.headers }),
    Response.redirect('https://queer.guide/'),
  ])
    expect(pageLoadDevice(request(), '/', res)).toBeNull();
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  ['CH', 'CH'],
  ['T1', 'XX'],
  [undefined, 'XX'],
  ['192.0.2.1', 'XX'],
])('sends only aggregate labels and normalized country for %s', async (country, expected) => {
  const send = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', send);
  await recordPageLoad(
    {
      SUPABASE_URL: 'https://example.org',
      SUPABASE_SERVICE_ROLE_KEY: 'fixture',
      ASSETS: { fetch },
    },
    'mobile',
    country,
    '/news',
    new Headers({
      'user-agent': 'Chrome/120 Edg/120',
      referer: 'https://m.example.co.uk/private?secret=123',
      cookie: 'private',
    }),
  );
  expect(send).toHaveBeenCalledWith(
    'https://example.org/rest/v1/rpc/record_server_page_load',
    expect.objectContaining({ method: 'POST', redirect: 'manual' }),
  );
  expect(send).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    p_device: 'mobile',
    p_country: expected,
    p_page: '/news',
    p_browser: 'Edge',
    p_source: 'example.co.uk',
  });
});

it('groups private and arbitrary paths while retaining resolved public pages', () => {
  expect(pageLabel('/')).toBe('/');
  expect(pageLabel('/city/berlin', true)).toBe('/city/berlin');
  for (const path of [
    '/share/private-token',
    '/@private',
    '/user/private',
    '/search/private',
    '/private',
    '/city/private',
  ])
    expect(pageLabel(path)).not.toContain('private');
});
it('separates absent, internal and external referrers without leaking IP addresses', () => {
  expect(trafficSource(null)).toBe('Direct / unknown');
  expect(trafficSource('https://www.queer.guide/inbox')).toBe('Internal');
  expect(trafficSource('https://queer.guide.example.com/path')).toBe('example.com');
  for (const ref of ['bad', 'http://127.0.0.1/', 'http://[::1]/', 'file:///private'])
    expect(trafficSource(ref)).toBe('Other');
});

it.each([
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
])('recognizes unmarked CI emulation only on runner networks: %s', (ua) => {
  const client = (asn: number) => Object.assign(request({ 'user-agent': ua }), { cf: { asn } });
  expect(pageLoadDevice(client(8075), '/', page)).toBeNull();
  expect(pageLoadDevice(client(36459), '/', page)).toBeNull();
  expect(pageLoadDevice(client(12345), '/', page)).toBeTruthy();
  expect(pageLoadDevice(request({ 'user-agent': ua + ' QueerGuideE2E/1' }), '/', page)).toBeNull();
  expect(pageLoadDevice(Object.assign(request(), { cf: { asn: 8075 } }), '/', page)).toBe(
    'desktop',
  );
});
