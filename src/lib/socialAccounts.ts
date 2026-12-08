import { PLATFORM_CONFIGS } from '@/components/profile/social/platformConfigs';

/** Verification tier. `verified` = cryptographic (fediverse/bio-token), `linked`
 *  = best-effort, `unverified` = self-declared. Phase 1 only writes 'unverified'. */
export type VerifiedStatus = 'unverified' | 'linked' | 'verified';

/** The server enforces each account's tier in addition to the profile's contact_visibility. */
export type AccountVisibility = 'public' | 'community' | 'friends' | 'private';

export interface SocialAccount {
  platform: string;
  url: string;
  handle?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  verified?: VerifiedStatus;
  visibility?: AccountVisibility;
  featured?: boolean;
  embed_enabled?: boolean;
  /** Adult/creator/dating platform — outing-risk. Set at add time, drives safe
   *  defaults (community visibility, no avatar fetch, no verify/embed) + 18+ badge. */
  sensitive?: boolean;
  /** Owner-written label shown instead of the platform name. */
  title?: string | null;
  /** Section heading this link sits under; consecutive links share one heading. */
  section?: string | null;
}

/** Split links into runs under their section heading, keeping stored order. */
export function groupBySection(accounts: SocialAccount[]) {
  const groups: { section: string; accounts: SocialAccount[] }[] = [];
  for (const account of accounts) {
    const section = account.section?.trim() ?? '';
    const last = groups[groups.length - 1];
    if (last && last.section === section) last.accounts.push(account);
    else groups.push({ section, accounts: [account] });
  }
  return groups;
}

/** Ensure a URL has a scheme. */
export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** Compile a PlatformConfig detection regex the same way the legacy manager did. */
function compileRegex(pattern: string): RegExp | null {
  try {
    const body = pattern.replace(/^\(\?i\)/, '').replace(/\\\\/g, '\\');
    return new RegExp(body, 'i');
  } catch {
    return null;
  }
}

/** Detect platform + handle (first capture group) from a social URL. Falls back
 *  to { platform: 'Website' } for anything that only matches the generic rule. */
export function detectPlatform(rawUrl: string): { platform: string; handle: string | null } {
  const url = normalizeUrl(rawUrl);
  // Skip the trailing generic 'Website' rule on the first pass so specific
  // platforms win even though the website regex matches almost anything.
  for (const config of PLATFORM_CONFIGS) {
    if (config.platform === 'Website') continue;
    const regex = compileRegex(config.urlDetectionRegex);
    const match = regex?.exec(url);
    if (match) {
      return { platform: config.platform, handle: match[1] ?? null };
    }
  }
  return { platform: 'Website', handle: null };
}

/** Sensitivity tier for a platform ('adult' | 'dating' | null). Looked up from
 *  the shared platform vocabulary so detection stays in one place. */
export function platformSensitivity(platform: string): 'adult' | 'dating' | null {
  const config = PLATFORM_CONFIGS.find((c) => c.platform === platform);
  return config?.sensitivity ?? null;
}

export function isSensitivePlatform(platform: string): boolean {
  return platformSensitivity(platform) !== null;
}

/** unavatar.io source slug for a platform, or null if we can't resolve an avatar
 *  for it. Drives the existing /avatar/resolve worker. Keep in sync with the
 *  worker's SOURCES allowlist (workers/image-cdn/src/avatarResolve.ts). */
const UNAVATAR_SOURCE: Record<string, string> = {
  Instagram: 'instagram',
  'X (Twitter)': 'twitter',
  GitHub: 'github',
  Telegram: 'telegram',
  YouTube: 'youtube',
  Twitch: 'twitch',
  TikTok: 'tiktok',
  SoundCloud: 'soundcloud',
  Reddit: 'reddit',
};

export function unavatarSource(platform: string): string | null {
  // Never fetch an avatar from an adult/dating site (could pull explicit imagery).
  if (isSensitivePlatform(platform)) return null;
  return UNAVATAR_SOURCE[platform] ?? null;
}

/** Best-effort display handle for a card: stored handle, else the last URL path
 *  segment, else the host. Always returns something printable. */
export function displayHandle(account: SocialAccount): string {
  if (account.handle) return account.handle.replace(/^@/, '');
  try {
    const u = new URL(normalizeUrl(account.url));
    const seg = u.pathname.split('/').filter(Boolean).pop();
    return seg ? seg.replace(/^@/, '') : u.hostname.replace(/^www\./, '');
  } catch {
    return account.url;
  }
}

/** Migrate a legacy social_links map ({platform: url}) to account objects. */
export function fromLegacyLinks(
  links: Record<string, unknown> | null | undefined,
): SocialAccount[] {
  if (!links || typeof links !== 'object') return [];
  return Object.entries(links)
    .filter(([, url]) => typeof url === 'string' && url.trim() !== '')
    .map(([platform, url]) => {
      const detected = detectPlatform(url as string);
      const resolvedPlatform = platform || detected.platform;
      const sensitive = isSensitivePlatform(resolvedPlatform);
      return {
        platform: resolvedPlatform,
        url: normalizeUrl(url as string),
        handle: detected.handle,
        verified: 'unverified' as VerifiedStatus,
        visibility: (sensitive ? 'community' : 'public') as AccountVisibility,
        featured: false,
        embed_enabled: false,
        sensitive,
      };
    });
}

/** Coerce whatever is in profile.social_accounts (jsonb) into typed accounts,
 *  falling back to the legacy social_links map when the array is empty/absent. */
export function readAccounts(
  socialAccounts: unknown,
  legacyLinks?: Record<string, unknown> | null,
): SocialAccount[] {
  if (Array.isArray(socialAccounts) && socialAccounts.length > 0) {
    return (socialAccounts as SocialAccount[]).filter(
      (a) => a && typeof a.url === 'string' && a.url,
    );
  }
  return fromLegacyLinks(legacyLinks);
}

/** Derive the back-compat social_links map from accounts (last write wins per platform).
 *  Sensitive accounts are EXCLUDED — the legacy map is read by ungated surfaces
 *  (SocialLinksDisplay in GroupMembersList / PersonalityDetail), so adult/dating
 *  links live only in the structured social_accounts array. */
export function toLegacyLinks(accounts: SocialAccount[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of accounts) {
    if (a.url && !a.sensitive && !isSensitivePlatform(a.platform)) out[a.platform] = a.url;
  }
  return out;
}
