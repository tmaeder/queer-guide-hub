import { describe, expect, it } from 'vitest';
import { scrubSecretPaths } from '../scrubSecretPaths';

const TOKEN = 'a'.repeat(64);

describe('scrubSecretPaths', () => {
  it('replaces the claim token in a path and in a full URL', () => {
    expect(scrubSecretPaths(`/claim/${TOKEN}`)).toBe('/claim/:token');
    expect(scrubSecretPaths(`https://queer.guide/de/claim/${TOKEN}?x=1#top`)).toBe(
      'https://queer.guide/de/claim/:token?x=1#top',
    );
  });

  it('replaces the group invite token', () => {
    expect(scrubSecretPaths(`/meet/groups/invite/${TOKEN}`)).toBe('/meet/groups/invite/:token');
  });

  it('drops the redirect param that points at a claim link', () => {
    expect(scrubSecretPaths(`/auth?redirect=${encodeURIComponent(`/claim/${TOKEN}`)}`)).toBe(
      '/auth',
    );
    expect(scrubSecretPaths(`/auth?mode=signup&redirect=%2Fclaim%2F${TOKEN}&next=%2F`)).toBe(
      '/auth?mode=signup',
    );
  });

  it('leaves unrelated URLs byte-for-byte unchanged', () => {
    for (const url of [
      '/',
      '/venues/bar-example?q=a b',
      'https://queer.guide/claim-username',
      '',
    ]) {
      expect(scrubSecretPaths(url)).toBe(url);
    }
  });
});
