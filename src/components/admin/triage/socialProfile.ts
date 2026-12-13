/**
 * Social profile links are previewed from the URL itself, never fetched: the big
 * platforms serve a login wall to server-side fetches, so a fetched "preview"
 * would read "Instagram – Log in".
 */
const PLATFORMS: Record<string, string> = {
  'instagram.com': 'Instagram',
  'facebook.com': 'Facebook',
  'fb.com': 'Facebook',
  'tiktok.com': 'TikTok',
  'x.com': 'X',
  'twitter.com': 'X',
  'threads.net': 'Threads',
  'linkedin.com': 'LinkedIn',
  'bsky.app': 'Bluesky',
};

export function socialProfile(url: string): { platform: string; handle: string | null } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^(www|m|mobile)\./, '');
  const platform = PLATFORMS[host];
  if (!platform) return null;
  const segments = parsed.pathname.split('/').filter(Boolean);
  const first = segments[0] === 'profile' || segments[0] === 'in' ? segments[1] : segments[0];
  const handle =
    first && !/^(p|reel|reels|share|pages|groups|events|watch|video)$/.test(first)
      ? first.replace(/^@/, '')
      : null;
  return { platform, handle: handle ? `@${decodeURIComponent(handle)}` : null };
}
