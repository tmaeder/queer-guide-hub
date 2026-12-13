import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://queer.guide';
const PUBLIC_PATH = /^\/(?:travel|cities|news|personalities|marketplace|city|country|venues|spots|villages|hotels|events|guides|history|tags|days|podcasts)(?:\/|$)/;

export function isSubmittableUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === ORIGIN && !url.username && !url.password && !url.search && !url.hash &&
      PUBLIC_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

// Cloudflare bot management answers GitHub Actions IPs with 403 on the custom
// domain, so a scheduled run validates against the Pages deployment, which
// serves the same Functions and the same queer.guide canonicals.
function viaOrigin(url, checkOrigin) {
  return checkOrigin ? url.replace(ORIGIN, checkOrigin) : url;
}

export function submissionUrls(values) {
  if (!Array.isArray(values) || values.length === 0 || values.length > 100) {
    throw new Error('Provide between 1 and 100 explicitly selected public URLs');
  }
  return [...new Set(values.map((value) => {
    const url = new URL(value);
    if (url.origin !== ORIGIN || url.username || url.password || url.search || url.hash ||
        !PUBLIC_PATH.test(url.pathname)) throw new Error('URL outside public canonical scope');
    return url.href;
  }))];
}

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gs)]
    .map((match) => [match[1].toLowerCase(), match[3]]));
}

export async function checkPublicPage(url, fetcher = fetch, checkOrigin) {
  const response = await fetcher(viaOrigin(url, checkOrigin), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Public HTML unavailable');
  }
  const html = await response.text();
  const robots = [response.headers.get('x-robots-tag') ?? ''];
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    if (/^(robots|bingbot|googlebot|yandex)$/i.test(attrs.name ?? '')) robots.push(attrs.content ?? '');
  }
  if (robots.some((value) => /\b(noindex|none)\b/i.test(value))) throw new Error('Excluded page');
  const canonicals = (html.match(/<link\b[^>]*>/gi) ?? []).map(attributes)
    .filter((attrs) => attrs.rel?.toLowerCase() === 'canonical').map((attrs) => attrs.href);
  if (canonicals.length !== 1 || canonicals[0] !== url) throw new Error('Noncanonical page');
}

export async function submitIndexNow(values, key, fetcher = fetch, { checkOrigin, skipPageChecks = false } = {}) {
  if (!/^[a-f0-9]{32}$/.test(key ?? '')) throw new Error('Missing or invalid IndexNow key');
  const urls = submissionUrls(values);
  const keyLocation = `${ORIGIN}/${key}.txt`;
  const proof = await fetcher(viaOrigin(keyLocation, checkOrigin), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (proof.status !== 200 || (await proof.text()).trim() !== key) throw new Error('Ownership proof unavailable');
  // Validate the entire batch before sending any notification.
  if (!skipPageChecks) for (const url of urls) await checkPublicPage(url, fetcher, checkOrigin);
  const response = await fetcher('https://api.indexnow.org/indexnow', {
    method: 'POST', signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'queer.guide', key, keyLocation, urlList: urls }),
  });
  if (![200, 202].includes(response.status)) throw new Error(`IndexNow rejected batch: HTTP ${response.status}`);
  return { submitted_at: new Date().toISOString(), http_status: response.status,
    urls: urls.length, ownership_verified: true, accepted: true,
    indexing_confirmed: false, key_validation_pending: response.status === 202 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const values = JSON.parse(await readFile(process.argv[2], 'utf8'));
    console.log(JSON.stringify(await submitIndexNow(values, process.env.INDEXNOW_KEY), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
