/** Cache the service worker parks Web Share Target files in (public/sw.js). */
export const SHARE_TARGET_CACHE = 'share-target-files';

/** Read and clear files shared into the app. Empty when there are none. */
export async function takeSharedFiles(): Promise<File[]> {
  if (typeof caches === 'undefined') return [];
  const cache = await caches.open(SHARE_TARGET_CACHE);
  const keys = await cache.keys();
  const files: File[] = [];
  for (const key of keys) {
    const res = await cache.match(key);
    if (!res) continue;
    const blob = await res.blob();
    const name = decodeURIComponent(res.headers.get('X-File-Name') ?? 'shared-file');
    files.push(
      new File([blob], name, { type: blob.type || res.headers.get('Content-Type') || '' }),
    );
  }
  await caches.delete(SHARE_TARGET_CACHE);
  return files;
}

/** First http(s) link in shared text. Android often puts the URL inside `text`. */
export function firstUrl(...values: (string | null | undefined)[]): string | null {
  for (const v of values) {
    const m = v?.match(/https?:\/\/[^\s<>"']+/i);
    if (m) return m[0].replace(/[.,;:!?)\]]+$/, '');
  }
  return null;
}

/** Share Target hand-off (see ShareTarget.tsx / public/sw.js): `?url=` or `?shared=files`. */
export function shareParams(search: string): string {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  const url = params.get('url');
  if (url) kept.set('url', url);
  if (params.get('shared') === 'files') kept.set('shared', 'files');
  const qs = kept.toString();
  return qs ? `?${qs}` : '';
}
