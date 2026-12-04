import { toR2ImageUrl } from './imageHost';
import type { ResolveImageUrlOpts } from './resolveImageUrl';

/** News photography is served from our existing mirror, never publisher CDNs.
 * Public publisher photos use the existing pull-through mirror while registry
 * assets load. Failed photos use the caller's editorial fallback; the browser
 * never requests the publisher directly.
 */
export function resolveNewsImage(opts: ResolveImageUrlOpts): string | null {
  const candidates = opts.preferThumb
    ? [opts.thumbnailUrl, opts.optimizedUrl, opts.imageUrl]
    : [opts.optimizedUrl, opts.thumbnailUrl, opts.imageUrl];
  for (const candidate of candidates) {
    if (!candidate || candidate.includes('\\')) continue;
    const localPath = candidate.startsWith('/') && !candidate.startsWith('//');
    try {
      // Parse local paths too: URL normalization can turn /\n/host into //host.
      const url = localPath ? new URL(candidate, 'https://queer.guide') : new URL(candidate);
      if (localPath && url.origin !== 'https://queer.guide') continue;
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port) {
        const mirrored = toR2ImageUrl(url.href);
        const mirror = new URL(mirrored);
        if (!['img.queer.guide', 'queer.guide'].includes(mirror.hostname)) continue;
        return localPath && mirror.origin === 'https://queer.guide'
          ? `${mirror.pathname}${mirror.search}${mirror.hash}`
          : mirror.href;
      }
    } catch {
      /* Invalid source: try the next verified mirror. */
    }
  }
  return null;
}
