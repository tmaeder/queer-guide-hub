import { describe, expect, it } from 'vitest';
import { newsOriginalPage } from '@/lib/newsOriginalPage';

const SHOW = 'https://www.queertheology.com/';

describe('newsOriginalPage', () => {
  it('keeps an episode or article page', () => {
    expect(newsOriginalPage('https://shows.acast.com/x/episodes/y', SHOW)).toBe(
      'https://shows.acast.com/x/episodes/y',
    );
  });

  it('falls back to the show website when url is an audio file behind a tracker', () => {
    expect(
      newsOriginalPage('https://pscrb.fm/rss/p/traffic.megaphone.fm/ABC123.mp3?updated=1', SHOW),
    ).toBe(SHOW);
    expect(newsOriginalPage('https://dts.podtrac.com/redirect.m4a/x/ep.m4a', SHOW)).toBe(SHOW);
  });

  it('falls back to the show website when url is a feed GUID', () => {
    expect(newsOriginalPage('Buzzsprout-19723536', SHOW)).toBe(SHOW);
    expect(newsOriginalPage('gid://art19-episode-locator/V0/abc', SHOW)).toBe(SHOW);
  });

  it('returns null when neither is a page', () => {
    expect(newsOriginalPage('Buzzsprout-19723536', null)).toBeNull();
    expect(newsOriginalPage('https://cdn.simplecast.com/audio/ep.mp3', 'feed-guid')).toBeNull();
  });
});
