import { describe, it, expect } from 'vitest';
import {
  linkCategory,
  splitLinksByCategory,
  detectPlatform,
  normalizeHandle,
  buildProfileUrl,
  extractSocialUrlsFromText,
  normalizeSocialLinks,
  canonicalizeUrl,
  isAdultPlatform,
  displayHandle,
  isShareOrWidgetUrl,
  orderedSocialLinks,
  SOCIAL_DISPLAY_ORDER,
  PLATFORMS,
  isLoginWallUrl,
  unwrapLoginWall,
} from './registry';

describe('Apple Music', () => {
  const url = 'https://music.apple.com/de/artist/baran-kok/1706497299';

  it('keeps artist links alongside an independent website', () => {
    expect(detectPlatform(url)).toBe('apple_music');
    expect(
      normalizeSocialLinks({ apple_music: url + '?l=en', website: 'https://example.org' }),
    ).toEqual({ apple_music: url, website: 'https://example.org' });
    expect(extractSocialUrlsFromText(url)).toEqual({ apple_music: url });
    expect(displayHandle('apple_music', normalizeHandle('apple_music', url)!)).toBeNull();
  });

  it('recognizes artist IDs and excludes album pages', () => {
    expect(buildProfileUrl('apple_music', '123')).toBe('https://music.apple.com/artist/123');
    expect(detectPlatform('https://music.apple.com/artist/123')).toBe('apple_music');
    expect(detectPlatform('https://music.apple.com/de/album/example/123')).toBe('website');
  });
});

describe('detectPlatform', () => {
  const cases: Array<[string, string | null]> = [
    ['https://instagram.com/queer.guide', 'instagram'],
    ['https://www.instagram.com/queer.guide/', 'instagram'],
    ['https://tiktok.com/@someone', 'tiktok'],
    ['https://www.youtube.com/@channelname', 'youtube'],
    ['https://youtube.com/channel/UC123abc', 'youtube'],
    ['https://facebook.com/StonewallUK', 'facebook'],
    ['https://x.com/handle', 'twitter'],
    ['https://twitter.com/handle', 'twitter'],
    ['https://threads.net/@user', 'threads'],
    ['https://bsky.app/profile/user.bsky.social', 'bluesky'],
    ['https://linkedin.com/in/some-person', 'linkedin'],
    ['https://linkedin.com/company/acme', 'linkedin'],
    ['https://t.me/channelname', 'telegram'],
    ['https://github.com/octocat', 'github'],
    ['https://reddit.com/user/spez', 'reddit'],
    ['https://twitch.tv/streamer', 'twitch'],
    ['https://open.spotify.com/artist/3abc123def', 'spotify'],
    ['https://soundcloud.com/artistname', 'soundcloud'],
    ['https://patreon.com/creator', 'patreon'],
    ['https://medium.com/@writer', 'medium'],
    ['https://tech.lgbt/@activist', 'mastodon'],
    ['https://ko-fi.com/artist', 'kofi'],
    ['https://onlyfans.com/creator', 'onlyfans'],
    ['https://fansly.com/creator', 'fansly'],
    ['https://fetlife.com/users/12345', 'fetlife'],
    ['https://www.joyclub.de/profile/abc', 'joyclub'],
    ['https://www.romeo.com/someguy', 'romeo'],
    ['https://www.planetromeo.com/someguy', 'romeo'],
    ['https://www.grindr.com/profile/abc', 'grindr'],
    ['https://www.pornhub.com/model/somebody', 'pornhub'],
    ['https://xhamster.com/creators/somebody', 'xhamster'],
    ['https://example.org/about', 'website'],
    ['instagram.com/noproto', 'instagram'],
    ['not a url', null],
    ['', null],
  ];
  it.each(cases)('%s -> %s', (url, expected) => {
    expect(detectPlatform(url)).toBe(expected);
  });

  it('does not misclassify known hosts as mastodon', () => {
    expect(detectPlatform('https://instagram.com/@weird')).not.toBe('mastodon');
    expect(detectPlatform('https://medium.com/@writer')).toBe('medium');
  });
});

describe('share-intent / widget / post-permalink exclusion', () => {
  const bad = [
    'https://www.facebook.com/sharer/sharer.php?u=https://example.com',
    'https://facebook.com/sharer.php?u=x',
    'http://www.facebook.com/share.php',
    'https://t.me/share/url?url=https://example.com',
    'https://twitter.com/intent/tweet?text=hi',
    'https://x.com/intent/follow?screen_name=x',
    'https://www.facebook.com/dialog/share?href=x',
    'https://www.instagram.com/reels/ABC123/',
    'https://instagram.com/reel/ABC123',
    'https://www.instagram.com/p/ABC123/',
    'https://www.facebook.com/watch/?v=123',
    'https://www.facebook.com/hashtag/pride',
    'https://www.instagram.com/explore/tags/pride/',
    'https://www.instagram.com/stories/someone/123/',
    'https://instagram.com/reels',
    'https://facebook.com/sharer',
    'https://t.me/share',
  ];

  it.each(bad)('isShareOrWidgetUrl(%s) is true', (url) => {
    expect(isShareOrWidgetUrl(url)).toBe(true);
  });

  it.each(bad)('detectPlatform(%s) is null', (url) => {
    expect(detectPlatform(url)).toBeNull();
  });

  it('does not flag real profile links', () => {
    for (const url of [
      'https://instagram.com/queer.guide',
      'https://facebook.com/StonewallUK',
      'https://x.com/handle',
      'https://t.me/channelname',
      'https://www.instagram.com/sharemyplate', // "share..." handle, not /share/
    ]) {
      expect(isShareOrWidgetUrl(url)).toBe(false);
    }
  });

  it('normalizeHandle rejects reserved first-path segments', () => {
    expect(normalizeHandle('instagram', 'https://instagram.com/reels/ABC123/')).toBeNull();
    expect(normalizeHandle('instagram', 'https://instagram.com/p/ABC123/')).toBeNull();
    expect(normalizeHandle('facebook', 'https://facebook.com/watch/?v=1')).toBeNull();
    expect(normalizeHandle('instagram', 'reels')).toBeNull();
    expect(normalizeHandle('instagram', '@p')).toBeNull();
  });

  it('extractSocialUrlsFromText ignores share/widget URLs', () => {
    const text = `Share: https://www.facebook.com/sharer/sharer.php?u=x
      Tweet: https://twitter.com/intent/tweet?text=hi
      Reel: https://instagram.com/reels/ABC123/
      Real: https://instagram.com/queer.guide`;
    const out = extractSocialUrlsFromText(text);
    expect(out.facebook).toBeUndefined();
    expect(out.twitter).toBeUndefined();
    expect(out.instagram).toBe('https://instagram.com/queer.guide');
  });

  it('normalizeSocialLinks strips junk stored under a known key', () => {
    const out = normalizeSocialLinks({
      instagram: 'https://instagram.com/reels',
      facebook: 'https://facebook.com/sharer/sharer.php?u=x',
      telegram: 'https://t.me/share',
      twitter: 'https://x.com/realhandle',
    });
    expect(out.instagram).toBeUndefined();
    expect(out.facebook).toBeUndefined();
    expect(out.telegram).toBeUndefined();
    expect(out.twitter).toBe('https://x.com/realhandle');
  });
});

describe('displayHandle', () => {
  it('returns clean handles and strips path prefixes', () => {
    expect(displayHandle('instagram', 'ilgaeurope')).toBe('ilgaeurope');
    expect(displayHandle('instagram', '@ilgaeurope')).toBe('ilgaeurope');
    expect(displayHandle('linkedin', 'company/ilga-europe')).toBe('ilga-europe');
    expect(displayHandle('linkedin', 'in/some-person')).toBe('some-person');
    expect(displayHandle('reddit', 'user/spez')).toBe('spez');
    expect(displayHandle('youtube', 'c/SomeName')).toBe('SomeName');
  });
  it('returns null for opaque YouTube channel ids', () => {
    expect(displayHandle('youtube', 'channel/UC-3gHlKwV6HsK9-3ZRF4hPg')).toBeNull();
    expect(displayHandle('youtube', 'UC-3gHlKwV6HsK9-3ZRF4hPg')).toBeNull();
  });
  it('returns null for empty / still-path-shaped', () => {
    expect(displayHandle('instagram', '')).toBeNull();
    expect(displayHandle('youtube', 'a/b/c')).toBeNull();
  });
});

describe('isAdultPlatform', () => {
  it('flags 18+ platforms and not SFW ones', () => {
    for (const k of [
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
      'xtube',
    ]) {
      expect(isAdultPlatform(k)).toBe(true);
    }
    for (const k of ['instagram', 'youtube', 'bluesky', 'kofi', 'patreon', 'website']) {
      expect(isAdultPlatform(k)).toBe(false);
    }
  });
});

describe('normalizeHandle', () => {
  it('extracts handles from URLs', () => {
    expect(normalizeHandle('instagram', 'https://instagram.com/queer.guide/')).toBe('queer.guide');
    expect(normalizeHandle('tiktok', 'https://tiktok.com/@dragrace')).toBe('dragrace');
    expect(normalizeHandle('twitter', 'https://x.com/handle')).toBe('handle');
    expect(normalizeHandle('telegram', 'https://t.me/channelname')).toBe('channelname');
  });
  it('strips a leading @ from bare handles', () => {
    expect(normalizeHandle('instagram', '@queer.guide')).toBe('queer.guide');
    expect(normalizeHandle('instagram', 'queer.guide')).toBe('queer.guide');
  });
  it('rebuilds mastodon user@host', () => {
    expect(normalizeHandle('mastodon', 'https://tech.lgbt/@activist')).toBe('activist@tech.lgbt');
  });
});

describe('buildProfileUrl', () => {
  it('builds canonical URLs from bare handles', () => {
    expect(buildProfileUrl('instagram', 'queer.guide')).toBe('https://instagram.com/queer.guide');
    expect(buildProfileUrl('tiktok', '@dragrace')).toBe('https://tiktok.com/@dragrace');
    expect(buildProfileUrl('twitter', 'handle')).toBe('https://x.com/handle');
    expect(buildProfileUrl('mastodon', 'activist@tech.lgbt')).toBe('https://tech.lgbt/@activist');
  });
  it('passes full URLs through', () => {
    expect(buildProfileUrl('instagram', 'https://instagram.com/x')).toBe('https://instagram.com/x');
  });
});

describe('canonicalizeUrl', () => {
  it('normalizes tracking/trailing junk to canonical', () => {
    expect(canonicalizeUrl('instagram', 'https://www.instagram.com/queer.guide/')).toBe(
      'https://instagram.com/queer.guide',
    );
  });
});

describe('extractSocialUrlsFromText', () => {
  it('finds social URLs in free text and ignores plain websites', () => {
    const text = `Follow us! https://instagram.com/venue and https://x.com/venue or visit https://venue.com`;
    const out = extractSocialUrlsFromText(text);
    expect(out.instagram).toBe('https://instagram.com/venue');
    expect(out.twitter).toBe('https://x.com/venue');
    expect(out.website).toBeUndefined();
  });
  it('keeps the first URL per platform', () => {
    const out = extractSocialUrlsFromText(
      'https://instagram.com/first https://instagram.com/second',
    );
    expect(out.instagram).toBe('https://instagram.com/first');
  });
});

describe('normalizeSocialLinks', () => {
  it('canonicalizes known keys and detects unknown keys from values', () => {
    const out = normalizeSocialLinks({
      instagram: 'https://www.instagram.com/venue/',
      ig: 'https://instagram.com/other',
      custom: 'https://x.com/venue',
      empty: '',
      bogus: 123 as unknown as string,
    });
    expect(out.instagram).toBe('https://instagram.com/venue');
    expect(out.twitter).toBe('https://x.com/venue');
  });
});

describe('orderedSocialLinks', () => {
  it('returns platforms in SOCIAL_DISPLAY_ORDER regardless of stored key order', () => {
    // jsonb returns keys sorted by length, which is how CLUB CITTA' rendered
    // YouTube before Facebook before Instagram.
    const keys = orderedSocialLinks({
      website: 'https://clubcitta.it',
      youtube: 'https://youtube.com/@clubcitta',
      instagram: 'https://instagram.com/clubcitta',
      facebook: 'https://facebook.com/clubcitta',
    }).map(([k]) => k);
    expect(keys).toEqual(['instagram', 'facebook', 'youtube', 'website']);
  });

  it('detects unknown keys and still orders them', () => {
    const keys = orderedSocialLinks({
      x: 'https://tiktok.com/@someone',
      y: 'https://instagram.com/someone',
    }).map(([k]) => k);
    expect(keys).toEqual(['instagram', 'tiktok']);
  });

  it('lists every registry platform exactly once, website last', () => {
    expect(new Set(SOCIAL_DISPLAY_ORDER).size).toBe(SOCIAL_DISPLAY_ORDER.length);
    expect([...SOCIAL_DISPLAY_ORDER].sort()).toEqual(PLATFORMS.map((p) => p.key).sort());
    expect(SOCIAL_DISPLAY_ORDER[SOCIAL_DISPLAY_ORDER.length - 1]).toBe('website');
  });
});

describe('login-wall URLs', () => {
  // Real values from prod (patroc import 2026-03, cleaned 2026-10-05).
  const FLUID =
    'https://www.instagram.com/accounts/login/?next=https%3A%2F%2Fwww.instagram.com%2Ffluidbcn%2F&is_from_rle';
  const BOXER =
    'https://www.instagram.com/accounts/login/?next=https%3A%2F%2Fwww.instagram.com%2FBoxerCafeBar%2F&is_from_rle';

  it('recognises an Instagram login wall and unwraps it to the guarded profile', () => {
    expect(isLoginWallUrl(FLUID)).toBe(true);
    expect(unwrapLoginWall(FLUID)).toBe('https://www.instagram.com/fluidbcn/');
    expect(unwrapLoginWall(BOXER)).toBe('https://www.instagram.com/BoxerCafeBar/');
  });

  it('resolves a relative next and a Facebook login.php', () => {
    expect(unwrapLoginWall('https://www.instagram.com/accounts/login/?next=%2Ffluidbcn%2F')).toBe(
      'https://www.instagram.com/fluidbcn/',
    );
    expect(
      unwrapLoginWall(
        'https://www.facebook.com/login.php?next=https%3A%2F%2Fwww.facebook.com%2Fclubcitta.official%2F',
      ),
    ).toBe('https://www.facebook.com/clubcitta.official/');
  });

  it('never treats a login wall as a profile with the handle "accounts"', () => {
    // The harvested value: the login page with its query stripped.
    expect(detectPlatform('https://www.instagram.com/accounts/login/')).toBeNull();
    expect(isShareOrWidgetUrl('https://www.instagram.com/accounts/login/')).toBe(true);
    expect(normalizeHandle('instagram', 'https://www.instagram.com/accounts/login/')).toBeNull();
  });

  it('detects, canonicalizes and normalizes through the wall', () => {
    expect(detectPlatform(FLUID)).toBe('instagram');
    expect(normalizeHandle('instagram', FLUID)).toBe('fluidbcn');
    expect(canonicalizeUrl('instagram', FLUID)).toBe('https://instagram.com/fluidbcn');
    expect(normalizeSocialLinks({ instagram: FLUID })).toEqual({
      instagram: 'https://instagram.com/fluidbcn',
    });
    expect(
      normalizeSocialLinks({ instagram: 'https://www.instagram.com/accounts/login/' }),
    ).toEqual({});
    expect(extractSocialUrlsFromText(`<a href="${FLUID}">IG</a>`)).toEqual({
      instagram: 'https://instagram.com/fluidbcn',
    });
  });

  it('rejects a next that leaves the platform or loops back to a wall', () => {
    expect(
      unwrapLoginWall(
        'https://www.instagram.com/accounts/login/?next=https%3A%2F%2Fevil.example%2Fx',
      ),
    ).toBeNull();
    expect(
      unwrapLoginWall(
        'https://www.instagram.com/accounts/login/?next=https%3A%2F%2Fwww.instagram.com%2Faccounts%2Flogin%2F',
      ),
    ).toBeNull();
    expect(unwrapLoginWall('https://www.instagram.com/accounts/login/')).toBeNull();
  });

  it('leaves /login and /accounts on ordinary websites alone', () => {
    expect(isLoginWallUrl('https://example.com/login')).toBe(false);
    expect(isShareOrWidgetUrl('https://example.com/accounts/login/')).toBe(false);
    expect(detectPlatform('https://example.com/login')).toBe('website');
  });
});

describe('link categories', () => {
  it('lists adult video hosts as performer pages, everything else as social', () => {
    expect(linkCategory('pornhub')).toBe('performer');
    expect(linkCategory('xhamster')).toBe('performer');
    expect(linkCategory('instagram')).toBe('social');
    expect(linkCategory('onlyfans')).toBe('social');
    expect(linkCategory('unknown-key')).toBe('social');
  });

  it('splits a social_links object by category', () => {
    const { social, performer } = splitLinksByCategory({
      instagram: 'https://instagram.com/a',
      pornhub: 'https://www.pornhub.com/pornstar/a',
      pornhub_2: 'https://www.pornhub.com/model/a',
    });
    expect(Object.keys(social)).toEqual(['instagram']);
    expect(Object.keys(performer)).toEqual(['pornhub', 'pornhub_2']);
  });
});
