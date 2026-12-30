import { describe, expect, it } from 'vitest';
import {
  artworkReuseAcceptanceIdentity,
  matchesAcceptedArtworkReuse,
} from '../../../supabase/functions/_shared/event-image-acceptance';

const code = 'IMAGE_CONTENT_REUSED';
const original = {
  url: 'https://example.org/artwork.jpg',
  content_hash: 'a'.repeat(64),
  event_count: 10,
};

describe('reviewed event artwork acceptance', () => {
  it('retains a legacy acceptance when only the reuse count changes', () => {
    expect(matchesAcceptedArtworkReuse(code, { ...original, event_count: 1053 }, original)).toBe(
      true,
    );
    expect(
      matchesAcceptedArtworkReuse(
        code,
        { ...original, event_count: 10 },
        { ...original, event_count: 245 },
      ),
    ).toBe(true);
  });

  it('requires review for changed bytes even at the same URL', () => {
    expect(
      matchesAcceptedArtworkReuse(code, { ...original, content_hash: 'b'.repeat(64) }, original),
    ).toBe(false);
  });

  it('requires review for another URL even when its bytes match', () => {
    expect(
      matchesAcceptedArtworkReuse(
        code,
        { ...original, url: 'https://example.org/replacement.jpg' },
        original,
      ),
    ).toBe(false);
  });

  it.each([
    'IMAGE_UNREACHABLE',
    'IMAGE_LOW_RESOLUTION',
    'IMAGE_LOW_RES',
    'IMAGE_MIME_INVALID',
    'IMAGE_MISSING',
    'IMAGE_REUSED',
  ])('never extends an artwork acceptance to %s', (otherCode) => {
    expect(artworkReuseAcceptanceIdentity(otherCode, original)).toBeNull();
    expect(matchesAcceptedArtworkReuse(otherCode, original, original)).toBe(false);
  });

  it.each([
    null,
    [],
    {},
    { ...original, content_hash: undefined },
    { ...original, content_hash: 'invalid' },
    { ...original, content_hash: 'a'.repeat(63) },
    { ...original, url: '' },
    { ...original, url: 'https://' },
    { ...original, url: 'data:image/png;base64,anything' },
    { ...original, url: ' https://example.org/artwork.jpg' },
    { ...original, event_count: '10' },
    { ...original, event_count: 9 },
    { ...original, event_count: 10.5 },
    { ...original, event_count: Number.NaN },
    { ...original, event_count: Number.POSITIVE_INFINITY },
    { ...original, unreviewed_context: true },
  ])('fails closed for incomplete or unexpected evidence: %j', (evidence) => {
    expect(artworkReuseAcceptanceIdentity(code, evidence)).toBeNull();
    expect(matchesAcceptedArtworkReuse(code, evidence, original)).toBe(false);
    expect(matchesAcceptedArtworkReuse(code, original, evidence)).toBe(false);
  });
});
