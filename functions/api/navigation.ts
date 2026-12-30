import { pageLabel, publicViewDevice, recordPageLoad } from '../_lib/serverPageLoads';
import type { Env } from '../_lib/sitemap';

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const headers = request.headers;
  const label = headers.get('x-qg-page');
  if (
    headers.get('origin') !== 'https://queer.guide' ||
    headers.get('sec-fetch-site') !== 'same-origin' ||
    headers.get('sec-fetch-dest') !== 'empty' ||
    headers.get('dnt') === '1' ||
    !label ||
    label.length > 240 ||
    pageLabel(label) !== label
  )
    return new Response(null, { status: 400 });

  const device = publicViewDevice(request, label);
  if (device) {
    waitUntil(
      recordPageLoad(env, device, request.cf?.country, label, headers, 'Internal navigation'),
    );
  }
  return new Response(null, { status: 204 });
};
