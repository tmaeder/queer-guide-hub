/**
 * Shared social-platform registry — single source of truth for platform
 * detection, handle normalization, and profile-URL building.
 *
 * Pure data + functions only (NO React imports) so the Deno twin at
 * supabase/functions/_shared/social.ts can mirror it verbatim. Icons are
 * mapped separately in src/lib/social/icons.tsx.
 *
 * Storage convention (matches personalities/profiles): social_links is a
 * jsonb map of platformKey -> full profile URL.
 */

export type SocialPlatformKey =
  | 'instagram'
  | 'facebook'
  | 'twitter'
  | 'tiktok'
  | 'youtube'
  | 'linkedin'
  | 'threads'
  | 'bluesky'
  | 'mastodon'
  | 'telegram'
  | 'github'
  | 'reddit'
  | 'twitch'
  | 'spotify'
  | 'apple_music'
  | 'soundcloud'
  | 'pinterest'
  | 'snapchat'
  | 'discord'
  | 'medium'
  | 'patreon'
  | 'kofi'
  // Creator / adult / hookup platforms — relevant to an LGBTQ+ audience
  // (creators, adult performers, community/dating). Flagged `adult` so the UI
  // can gate or badge them; never auto-displayed louder than the rest.
  | 'onlyfans'
  | 'fansly'
  | 'fetlife'
  | 'joyclub'
  | 'romeo'
  | 'grindr'
  | 'scruff'
  | 'recon'
  | 'pornhub'
  | 'xhamster'
  | 'xvideos'
  | 'xtube'
  | 'shop'
  | 'website';

/**
 * Adult video hosts run several profile namespaces side by side, and the same
 * handle in two of them is usually two DIFFERENT people —
 * `pornhub.com/model/chris-allen` redirects to `/users/chris-allen` while
 * `/pornstar/chris-allen` is a separate, live pornstar page. So the namespace
 * is part of the handle (`pornstar/chris-allen`) and is preserved verbatim
 * through canonicalization; only a bare handle gets the curated default.
 */
function withNamespace(handle: string, fallback: string): string {
  const h = handle.replace(/^@/, '').replace(/^\/+/, '');
  return h.includes('/') ? h : `${fallback}/${h}`;
}

export interface PlatformDef {
  key: SocialPlatformKey;
  label: string;
  /** Detects the platform from a full URL; capture group 1 is the handle when present. */
  detect: RegExp;
  /** Builds a canonical profile URL from a bare handle (no leading @). */
  build: (handle: string) => string;
  /** 18+ / NSFW platform — the UI may gate or badge these. */
  adult?: boolean;
  /**
   * What kind of link this is. `performer` is a performer's page on an adult
   * video host (Pornhub, xHamster, …): listed apart from social profiles, not
   * among them. Unset means `social`.
   */
  category?: LinkCategory;
}

export type LinkCategory = 'social' | 'performer';

/**
 * Ordered most-specific first; `website` is the catch-all and MUST stay last.
 * Mastodon is intentionally placed late — its host is dynamic, so it only
 * matches the `https://host/@user` shape after every fixed-host platform.
 */
export const PLATFORMS: PlatformDef[] = [
  {
    key: 'instagram',
    label: 'Instagram',
    detect: /^https?:\/\/(?:www\.)?instagram\.com\/([a-z0-9._]{1,30})\/?/i,
    build: (h) => `https://instagram.com/${h}`,
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    detect: /^https?:\/\/(?:www\.)?tiktok\.com\/@([a-z0-9._]{2,24})\/?/i,
    build: (h) => `https://tiktok.com/@${h.replace(/^@/, '')}`,
  },
  {
    key: 'youtube',
    label: 'YouTube',
    detect:
      /^https?:\/\/(?:www\.)?youtube\.com\/(@[a-z0-9._-]{3,30}|channel\/[a-z0-9_-]+|c\/[a-z0-9._-]+|user\/[a-z0-9._-]+)\/?/i,
    build: (h) => `https://youtube.com/${h.startsWith('@') || h.includes('/') ? h : '@' + h}`,
  },
  {
    key: 'facebook',
    label: 'Facebook',
    // `/p/<Name>-<id>` is a Facebook page (newer pages), not a post as on Instagram.
    detect: /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/(p\/[^/?#]+|[a-z0-9.]{2,})\/?/i,
    build: (h) => `https://facebook.com/${h}`,
  },
  {
    key: 'twitter',
    label: 'X',
    detect: /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([a-z0-9_]{1,15})\/?/i,
    build: (h) => `https://x.com/${h.replace(/^@/, '')}`,
  },
  {
    key: 'threads',
    label: 'Threads',
    detect: /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/@?([a-z0-9._]{1,30})\/?/i,
    build: (h) => `https://threads.net/@${h.replace(/^@/, '')}`,
  },
  {
    key: 'bluesky',
    label: 'Bluesky',
    detect: /^https?:\/\/(?:www\.)?bsky\.app\/profile\/([a-z0-9.:-]+)\/?/i,
    build: (h) => `https://bsky.app/profile/${h.replace(/^@/, '')}`,
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    detect:
      /^https?:\/\/(?:www\.)?linkedin\.com\/(in\/[a-z0-9-]{3,100}|company\/[a-z0-9-]{2,100})\/?/i,
    build: (h) => `https://linkedin.com/${h.includes('/') ? h : 'in/' + h}`,
  },
  {
    key: 'telegram',
    label: 'Telegram',
    detect: /^https?:\/\/(?:t\.me|telegram\.me)\/([a-z0-9_]{4,32})\/?/i,
    build: (h) => `https://t.me/${h.replace(/^@/, '')}`,
  },
  {
    key: 'github',
    label: 'GitHub',
    detect: /^https?:\/\/(?:www\.)?github\.com\/([a-z0-9](?:-?[a-z0-9]){0,38})\/?$/i,
    build: (h) => `https://github.com/${h}`,
  },
  {
    key: 'reddit',
    label: 'Reddit',
    detect: /^https?:\/\/(?:www\.)?reddit\.com\/(?:u|user)\/([a-z0-9_-]{3,20})\/?/i,
    build: (h) => `https://reddit.com/user/${h.replace(/^\/?(u|user)\//, '')}`,
  },
  {
    key: 'twitch',
    label: 'Twitch',
    detect: /^https?:\/\/(?:www\.)?twitch\.tv\/([a-z0-9_]{3,25})\/?/i,
    build: (h) => `https://twitch.tv/${h}`,
  },
  {
    key: 'spotify',
    label: 'Spotify',
    detect: /^https?:\/\/open\.spotify\.com\/(artist|user|show)\/([0-9a-z._-]{3,40})\/?/i,
    build: (h) => `https://open.spotify.com/artist/${h}`,
  },
  {
    key: 'apple_music',
    label: 'Apple Music',
    detect: /^https?:\/\/music\.apple\.com\/((?:[a-z]{2}\/)?artist\/(?:[^/?#]+\/)?\d+)\/?(?:[?#]|$)/i,
    build: (h) => `https://music.apple.com/${h.includes('/') ? h : 'artist/' + h}`,
  },
  {
    key: 'soundcloud',
    label: 'SoundCloud',
    detect: /^https?:\/\/(?:www\.)?soundcloud\.com\/([a-z0-9_-]{3,40})\/?/i,
    build: (h) => `https://soundcloud.com/${h}`,
  },
  {
    key: 'pinterest',
    label: 'Pinterest',
    detect: /^https?:\/\/(?:www\.)?pinterest\.(?:com|[a-z.]{2,6})\/([a-z0-9_-]{3,30})\/?/i,
    build: (h) => `https://pinterest.com/${h}`,
  },
  {
    key: 'snapchat',
    label: 'Snapchat',
    detect: /^https?:\/\/(?:www\.)?snapchat\.com\/(?:add|@)\/([a-z0-9_.-]{3,15})\/?/i,
    build: (h) => `https://snapchat.com/add/${h}`,
  },
  {
    key: 'discord',
    label: 'Discord',
    detect: /^https?:\/\/(?:discord\.(?:gg|com\/invite)|discord\.com\/users)\/([a-z0-9-]+)\/?/i,
    build: (h) =>
      /^\d{16,20}$/.test(h) ? `https://discord.com/users/${h}` : `https://discord.gg/${h}`,
  },
  {
    key: 'medium',
    label: 'Medium',
    detect: /^https?:\/\/(?:www\.)?medium\.com\/@([a-z0-9_.]{1,30})\/?/i,
    build: (h) => `https://medium.com/@${h.replace(/^@/, '')}`,
  },
  {
    key: 'patreon',
    label: 'Patreon',
    detect: /^https?:\/\/(?:www\.)?patreon\.com\/([a-z0-9_-]{3,100})\/?/i,
    build: (h) => `https://patreon.com/${h}`,
  },
  {
    key: 'kofi',
    label: 'Ko-fi',
    detect: /^https?:\/\/(?:www\.)?ko-fi\.com\/([a-z0-9_-]{3,30})\/?/i,
    build: (h) => `https://ko-fi.com/${h}`,
  },
  // ---- Creator / adult / hookup platforms (18+) ----
  {
    key: 'onlyfans',
    label: 'OnlyFans',
    detect: /^https?:\/\/(?:www\.)?onlyfans\.com\/([a-z0-9._-]{3,50})\/?/i,
    build: (h) => `https://onlyfans.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'fansly',
    label: 'Fansly',
    detect: /^https?:\/\/(?:www\.)?fansly\.com\/([a-z0-9._-]{2,50})\/?/i,
    build: (h) => `https://fansly.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'fetlife',
    label: 'FetLife',
    detect: /^https?:\/\/(?:www\.)?fetlife\.com\/(users\/\d+|[a-z0-9._-]{2,40})\/?/i,
    build: (h) => `https://fetlife.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'joyclub',
    label: 'JoyClub',
    detect: /^https?:\/\/(?:www\.)?joyclub\.(?:de|com)\//i,
    build: (h) => (/^https?:\/\//i.test(h) ? h : `https://www.joyclub.de/${h}`),
    adult: true,
  },
  {
    key: 'romeo',
    label: 'ROMEO',
    detect: /^https?:\/\/(?:www\.)?(?:romeo|planetromeo|gayromeo)\.com\/([a-z0-9._-]{2,40})\/?/i,
    build: (h) => `https://www.romeo.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'grindr',
    label: 'Grindr',
    detect: /^https?:\/\/(?:www\.)?grindr\.com\/(?:profile\/)?([a-z0-9._-]{3,40})\/?/i,
    build: (h) => `https://www.grindr.com/profile/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'scruff',
    label: 'SCRUFF',
    detect: /^https?:\/\/(?:www\.)?scruff\.com\/([a-z0-9._-]{2,40})\/?/i,
    build: (h) => `https://www.scruff.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'recon',
    label: 'Recon',
    detect: /^https?:\/\/(?:www\.)?recon\.com\/([a-z0-9._-]{2,40})\/?/i,
    build: (h) => `https://www.recon.com/${h.replace(/^@/, '')}`,
    adult: true,
  },
  {
    key: 'pornhub',
    label: 'Pornhub',
    detect:
      /^https?:\/\/(?:[a-z]+\.)?pornhub\.com\/((?:model|pornstar|users)\/[a-z0-9._%-]{2,50})\/?/i,
    build: (h) => `https://www.pornhub.com/${withNamespace(h, 'pornstar')}`,
    adult: true,
    category: 'performer',
  },
  {
    key: 'xhamster',
    label: 'xHamster',
    detect:
      /^https?:\/\/(?:[a-z]+\.)?xhamster\.com\/((?:creators|pornstars|users)\/[a-z0-9._%-]{2,50})\/?/i,
    build: (h) => `https://xhamster.com/${withNamespace(h, 'pornstars')}`,
    adult: true,
    category: 'performer',
  },
  {
    key: 'xvideos',
    label: 'xVideos',
    detect:
      /^https?:\/\/(?:[a-z]+\.)?xvideos\.com\/((?:models|profiles|pornstars)\/[a-z0-9._%-]{2,50})\/?/i,
    build: (h) => `https://www.xvideos.com/${withNamespace(h, 'models')}`,
    adult: true,
    category: 'performer',
  },
  {
    key: 'xtube',
    label: 'xTube',
    detect: /^https?:\/\/(?:www\.)?xtube\.com\/([a-z0-9._-]{2,50})\/?/i,
    build: (h) => `https://www.xtube.com/${h.replace(/^@/, '')}`,
    adult: true,
    category: 'performer',
  },
  {
    key: 'mastodon',
    label: 'Mastodon',
    // Dynamic host; only matches the /@user shape on a non-known host.
    detect: /^https?:\/\/([a-z0-9.-]+\.[a-z]{2,})\/@([a-z0-9_.]{1,30})\/?$/i,
    build: (h) => {
      // Accept "user@host" or a full URL fragment.
      const m = h.match(/^@?([a-z0-9_.]+)@([a-z0-9.-]+)$/i);
      return m ? `https://${m[2]}/@${m[1]}` : `https://${h}`;
    },
  },
  {
    // Merch/shop link (e.g. an artist's store). No URL shape identifies a
    // shop, so it is never auto-detected — admins add it explicitly.
    key: 'shop',
    label: 'Shop',
    detect: /^$/,
    build: (h) => (/^https?:\/\//i.test(h) ? h : `https://${h}`),
  },
  {
    key: 'website',
    label: 'Website',
    detect: /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i,
    build: (h) => (/^https?:\/\//i.test(h) ? h : `https://${h}`),
  },
];

const BY_KEY = new Map(PLATFORMS.map((p) => [p.key, p]));

/** Hosts that should NOT be misread as a generic mastodon `/@user` profile. */
const KNOWN_HOSTS =
  /(instagram|tiktok|youtube|facebook|twitter|x|threads|bsky|linkedin|t\.me|telegram|github|reddit|twitch|spotify|soundcloud|pinterest|snapchat|discord|medium|patreon|ko-fi|onlyfans|fansly|fetlife|joyclub|romeo|planetromeo|gayromeo|grindr|scruff|recon|pornhub|xhamster|xvideos|xtube)\./i;

/**
 * Share-button / widget / post-permalink paths that are NOT profile links.
 * Harvesting pages picks these up off share widgets and embedded posts
 * (facebook.com/sharer/sharer.php, t.me/share/url, twitter.com/intent/tweet,
 * instagram.com/reels/<id>/, facebook.com/watch/, …); they must never be
 * stored or treated as a social profile.
 */
const SHARE_WIDGET_RE =
  /\/(?:sharer?\.php|sharer|share\/url|share|intent|dialog|reels?|p|watch|hashtag|explore|stories)(?:[/?#]|$)/i;

/** First path segments that are platform features/permalinks, never handles. */
const RESERVED_HANDLES = new Set([
  'reels',
  'reel',
  'p',
  'share',
  'intent',
  'sharer',
  'watch',
  'hashtag',
  'explore',
  'stories',
  'dialog',
  'search',
  'share_channel',
]);

/** Facebook's `/p/<Name>-<id>` page URL. Instagram's `/p/<id>` is a post. */
const FACEBOOK_PAGE_RE = /^https?:\/\/(?:(?:www|m|web)\.)?facebook\.com\/p\/[^/?#]+/i;

function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLES.has(handle.trim().toLowerCase().replace(/^@/, ''));
}

/** True for share-button / widget / post-permalink URLs that aren't profiles. */
export function isShareOrWidgetUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const url = ensureHttp(rawUrl.trim());
  if (FACEBOOK_PAGE_RE.test(url)) return false;
  if (SHARE_WIDGET_RE.test(url) || LOGIN_WALL_RE.test(url)) return true;
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean)[0];
    return seg ? isReservedHandle(seg) : false;
  } catch {
    return false;
  }
}

/**
 * Login-wall pages that a platform serves to an anonymous client in place of
 * a profile. Instagram answers an unauthenticated GET for
 * `instagram.com/fluidbcn/` with a redirect to
 * `instagram.com/accounts/login/?next=https%3A%2F%2Fwww.instagram.com%2Ffluidbcn%2F`,
 * so anything that follows redirects and keeps the final URL stores the login
 * page instead of the profile. The path then parses as an Instagram "profile"
 * with the handle `accounts`. 2026-03 patroc imports stored 35 venue websites
 * this way, and `backfill-social-links.mjs` turned them into 11 venue
 * Instagram links pointing at `instagram.com/accounts/login/`.
 *
 * Scoped to the platform hosts on purpose: `isShareOrWidgetUrl` applies to
 * every URL, including plain venue websites, where `/login` or `/accounts`
 * is an ordinary page and must not be dropped.
 */
const LOGIN_WALL_RE =
  /^https?:\/\/(?:[a-z]+\.)?(?:instagram|facebook)\.com\/(?:accounts\/login|login(?:\.php)?|challenge|checkpoint)(?:[/?#]|$)/i;

/** True for a platform login/challenge page served in place of a profile. */
export function isLoginWallUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return LOGIN_WALL_RE.test(ensureHttp(rawUrl.trim()));
}

/** Facebook's numeric and legacy profiles use more than a single handle segment. */
function facebookProfileIdentifier(url: URL): string | null {
  if (!/^(?:(?:www|m|web)\.)?facebook\.com$/i.test(url.hostname)) return null;
  const path = url.pathname.replace(/^\/+|\/+$/g, '');
  if (/^profile\.php$/i.test(path)) {
    const id = url.searchParams.get('id');
    // Keep IDs as strings: some published IDs exceed JavaScript's safe integer range.
    return id && /^\d+$/.test(id) ? `profile.php?id=${id}` : null;
  }
  if (/^(?:people|pages|groups|p)\/[^/]+(?:\/[^/]+)*$/i.test(path)) return path;
  return null;
}

/**
 * The profile URL a login wall was guarding, recovered from its own `next=`
 * parameter, or null when the URL is not a login wall or carries no usable
 * same-platform target. A relative `next` (`/fluidbcn/`) resolves against the
 * login page's host. A target that is itself a login wall or a share/post
 * permalink is rejected rather than trusted.
 */
export function unwrapLoginWall(rawUrl: string): string | null {
  if (!isLoginWallUrl(rawUrl)) return null;
  try {
    const login = new URL(ensureHttp(rawUrl.trim()));
    const next = login.searchParams.get('next');
    if (!next) return null;
    const target = new URL(next, login.origin);
    const sameHost =
      target.hostname.replace(/^(?:www|m|web)\./, '') ===
      login.hostname.replace(/^(?:www|m|web)\./, '');
    if (!sameHost || !/^https?:$/.test(target.protocol)) return null;
    const identity = facebookProfileIdentifier(target);
    const url = `https://${target.hostname}${identity ? `/${identity}` : target.pathname}`;
    if (LOGIN_WALL_RE.test(url) || isShareOrWidgetUrl(url)) return null;
    return target.pathname.split('/').filter(Boolean).length ? url : null;
  } catch {
    return null;
  }
}

/** `rawUrl` with a login wall replaced by the profile it guards, else unchanged. */
function resolveLoginWall(rawUrl: string): string {
  return unwrapLoginWall(rawUrl) ?? rawUrl;
}

/** True for 18+/NSFW platforms (OnlyFans, Fansly, FetLife, ROMEO, Pornhub, …). */
export function isAdultPlatform(key: string): boolean {
  return BY_KEY.get(key as SocialPlatformKey)?.adult === true;
}

function ensureHttp(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** Returns the platform key for a URL, or null. `website` is returned for any other http(s) URL. */
export function detectPlatform(rawUrl: string): SocialPlatformKey | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const url = ensureHttp(resolveLoginWall(rawUrl.trim()));
  if (isShareOrWidgetUrl(url)) return null;
  for (const p of PLATFORMS) {
    if (p.key === 'website') continue;
    if (p.key === 'mastodon' && KNOWN_HOSTS.test(url)) continue;
    if (p.detect.test(url)) return p.key;
  }
  return BY_KEY.get('website')!.detect.test(url) ? 'website' : null;
}

/** Extracts the bare handle (no leading @) from a platform URL, or null. */
export function normalizeHandle(platform: SocialPlatformKey, urlOrHandle: string): string | null {
  if (!urlOrHandle) return null;
  const def = BY_KEY.get(platform);
  if (!def) return null;
  const value = resolveLoginWall(urlOrHandle.trim());
  // Already a bare handle (no protocol, no dots-as-host) — strip a leading @.
  if (!/^https?:\/\//i.test(value) && !value.includes('/')) {
    const bare = value.replace(/^@/, '');
    if (!bare || isReservedHandle(bare)) return null;
    return bare;
  }
  if (isShareOrWidgetUrl(value)) return null;
  const m = ensureHttp(value).match(def.detect);
  if (!m) return null;
  if (platform === 'facebook') {
    const url = new URL(ensureHttp(value));
    if (/^\/(?:profile\.php|people|pages|groups)(?:\/|$)/i.test(url.pathname)) {
      return facebookProfileIdentifier(url);
    }
  }
  // Mastodon captures host in g1 and user in g2; rebuild as user@host.
  if (platform === 'mastodon' && m[2]) return `${m[2]}@${m[1]}`;
  const handle = (m[2] ?? m[1] ?? '').replace(/^@/, '');
  if (!handle || isReservedHandle(handle)) return null;
  return handle;
}

/** Builds a canonical profile URL from a platform + handle (or passes a full URL through). */
export function buildProfileUrl(platform: SocialPlatformKey, handle: string): string {
  const def = BY_KEY.get(platform) ?? BY_KEY.get('website')!;
  if (/^https?:\/\//i.test(handle)) return handle;
  return def.build(handle.replace(/^@/, ''));
}

export function linkCategory(platform: string): LinkCategory {
  return BY_KEY.get(platform as SocialPlatformKey)?.category ?? 'social';
}

/** Splits an entity's social_links object into social profiles and performer pages. */
export function splitLinksByCategory(
  links: Record<string, unknown> | null | undefined,
): Record<LinkCategory, Record<string, unknown>> {
  const out: Record<LinkCategory, Record<string, unknown>> = { social: {}, performer: {} };
  for (const [key, value] of Object.entries(links ?? {})) {
    out[linkCategory(key.replace(/_\d+$/, ''))][key] = value;
  }
  return out;
}

export function platformLabel(platform: string): string {
  return BY_KEY.get(platform as SocialPlatformKey)?.label ?? platform;
}

/**
 * A human-friendly handle for display (e.g. "@name"), or null when the
 * identifier is opaque and shouldn't be shown — a YouTube channel id
 * (`channel/UC…`) or any residual path. Strips readable path prefixes like
 * `in/`, `company/`, `c/`, `user/`, `profile/` so cards don't show
 * "@company/acme" or "@channel/UC-3gHl…".
 */
export function displayHandle(_platform: SocialPlatformKey, handle: string): string | null {
  if (!handle) return null;
  let h = handle.replace(/^@/, '');
  // Strip a leading namespace segment. The adult video hosts keep the
  // namespace IN the handle (`pornstar/jay-magnus`) because it disambiguates
  // two different people, but it is noise to a reader.
  const m = h.match(
    /^(?:channel|c|user|users|company|in|profile|profiles|model|models|pornstar|pornstars|creators)\/(.+)$/i,
  );
  if (m) h = m[1];
  // Opaque YouTube channel id — no readable handle.
  if (/^UC[\w-]{20,}$/.test(h)) return null;
  // Anything still path-shaped is too complex to show cleanly.
  if (h.includes('/')) return null;
  return h || null;
}

/**
 * Scans free text / HTML for social profile URLs and returns a
 * platformKey -> url map (first URL wins per platform). Used by the
 * ingestion pipeline and backfill. `website` matches are ignored here to
 * avoid capturing every link on a page.
 */
export function extractSocialUrlsFromText(
  text: string,
): Partial<Record<SocialPlatformKey, string>> {
  const out: Partial<Record<SocialPlatformKey, string>> = {};
  if (!text) return out;
  const urls = text.match(/https?:\/\/[^\s"'<>)\]]+/gi) ?? [];
  for (const raw of urls) {
    const url = raw.replace(/[.,);]+$/, '');
    const key = detectPlatform(url);
    if (!key || key === 'website') continue;
    if (!out[key]) out[key] = canonicalizeUrl(key, url);
  }
  return out;
}

/** Normalizes a detected URL to its canonical handle-based form. */
export function canonicalizeUrl(platform: SocialPlatformKey, url: string): string {
  const resolved = resolveLoginWall(url);
  const handle = normalizeHandle(platform, resolved);
  return handle ? buildProfileUrl(platform, handle) : ensureHttp(resolved);
}

/** Returns canonical social profile URLs as a schema.org `sameAs` array. */
export function socialSameAs(input: Record<string, unknown> | null | undefined): string[] {
  return Object.values(normalizeSocialLinks(input));
}

/**
 * Normalizes a whole social_links object: drops empties, detects platform
 * keys from values when the key is unknown, and canonicalizes URLs.
 */
const BARE_WEBSITE =
  /^www\.|\.(com|net|org|edu|gov|de|ch|at|fr|es|it|nl|be|uk|io|co|mx|info|biz|us|ca|au)$/i;

export function normalizeSocialLinks(
  input: Record<string, unknown> | null | undefined,
): Partial<Record<SocialPlatformKey, string>> {
  const out: Partial<Record<SocialPlatformKey, string>> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input)) {
    if (!v || typeof v !== 'string') continue;
    // A login wall stored under a known key is unwrapped to the profile it
    // guards; one with no recoverable target is dropped below like a share widget.
    const raw = resolveLoginWall(v.trim());
    const url = ensureHttp(raw);
    // Drop share-widget/post-permalink junk even when stored under a known key.
    if (isShareOrWidgetUrl(url)) continue;
    const known = BY_KEY.has(k as SocialPlatformKey) ? (k as SocialPlatformKey) : null;
    // A bare value under a platform key is a handle ("montagelaguna"). Prefixing
    // it with https:// first turned it into a dead link to a host of that name.
    // A bare website ("condomerie.com") is not this platform's profile.
    const bare =
      known !== null && known !== 'website' && !/^https?:\/\//i.test(raw) && !raw.includes('/');
    if (bare && BARE_WEBSITE.test(raw)) continue;
    const key = known ?? detectPlatform(url);
    if (!key) continue;
    const canonical = canonicalizeUrl(key, bare ? raw : url);
    // A platform's bare homepage (https://www.instagram.com/) is not a profile.
    if (key !== 'website' && /^https?:\/\/[^/?#]+\/?$/i.test(canonical)) continue;
    if (!out[key]) out[key] = canonical;
  }
  return out;
}

/**
 * Fixed display order for social icon rows. Every surface renders platforms
 * in this sequence, independent of the key order stored in the jsonb (which
 * Postgres sorts by key LENGTH, so the raw order is arbitrary to a reader).
 * Deliberately separate from PLATFORMS, whose order is a DETECTION order
 * (most-specific first, mastodon late because its host is dynamic).
 * Unlisted keys sort after every listed one; `website` is always last.
 */
export const SOCIAL_DISPLAY_ORDER: readonly SocialPlatformKey[] = [
  'instagram',
  'facebook',
  'tiktok',
  'youtube',
  'twitter',
  'threads',
  'bluesky',
  'mastodon',
  'linkedin',
  'telegram',
  'discord',
  'spotify',
  'apple_music',
  'soundcloud',
  'twitch',
  'reddit',
  'pinterest',
  'snapchat',
  'github',
  'medium',
  'patreon',
  'kofi',
  'onlyfans',
  'fansly',
  'fetlife',
  'joyclub',
  'romeo',
  'grindr',
  'scruff',
  'recon',
  'pornhub',
  'xhamster',
  'xvideos',
  'xtube',
  'shop',
  'website',
];

const DISPLAY_RANK = new Map(SOCIAL_DISPLAY_ORDER.map((k, i) => [k, i]));

/** Normalized social links as [key, url] pairs in SOCIAL_DISPLAY_ORDER. */
export function orderedSocialLinks(
  input: Record<string, unknown> | null | undefined,
): Array<[SocialPlatformKey, string]> {
  const rank = (k: SocialPlatformKey) => DISPLAY_RANK.get(k) ?? SOCIAL_DISPLAY_ORDER.length - 1.5;
  return (Object.entries(normalizeSocialLinks(input)) as Array<[SocialPlatformKey, string]>).sort(
    ([a], [b]) => rank(a) - rank(b),
  );
}
