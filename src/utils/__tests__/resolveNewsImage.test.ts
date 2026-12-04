import { describe, expect, it } from 'vitest';
import { resolveNewsImage } from '../resolveNewsImage';
import { toR2ImageUrl } from '../imageHost';

describe('news image privacy boundary', () => {
  it('never hotlinks an original while mirrors are pending or absent', () => {
    for (const imageUrl of [
      'https://images.pexels.com/photo.jpg',
      'https://publisher.example/photo.jpg',
    ]) {
      const mirrored = resolveNewsImage({ imageUrl });
      expect(mirrored).toBe(toR2ImageUrl(imageUrl));
      expect(new URL(mirrored!).origin).toBe('https://img.queer.guide');
    }
  });
  it('uses the uploaded mirror and honors the thumbnail preference', () => {
    const opts = {
      imageUrl: 'https://publisher.example/a.jpg',
      optimizedUrl: 'https://img.queer.guide/images/a.jpg',
      thumbnailUrl: 'https://img.queer.guide/thumb/images/a.jpg',
    };
    expect(resolveNewsImage(opts)).toBe(opts.optimizedUrl);
    expect(resolveNewsImage({ ...opts, preferThumb: true })).toBe(opts.thumbnailUrl);
  });
  it('mirrors lookalike hosts instead of trusting them as local', () => {
    const imageUrl = 'https://img.queer.guide.evil.test/a.jpg';
    expect(resolveNewsImage({ imageUrl })).toBe(toR2ImageUrl(imageUrl));
    expect(new URL(resolveNewsImage({ imageUrl })!).hostname).toBe('img.queer.guide');
  });
  it('rejects private storage and signed URLs rather than copying them publicly', () => {
    for (const imageUrl of [
      'https://example.supabase.co/storage/v1/object/sign/private/a.jpg?token=secret',
      'https://bucket.s3.amazonaws.com/a.jpg?X-Amz-Signature=secret',
    ]) {
      expect(resolveNewsImage({ imageUrl })).toBeNull();
    }
  });
  it('accepts local images but rejects malformed paths and insecure URLs', () => {
    expect(resolveNewsImage({ imageUrl: '/images/news.webp' })).toBe('/images/news.webp');
    for (const imageUrl of [
      '//publisher.example/a.jpg',
      '/\n/publisher.example/a.jpg',
      '/\t/publisher.example/a.jpg',
      '/\\publisher.example/a.jpg',
      'http://img.queer.guide/a.jpg',
      'data:image/png;base64,foo',
      'https://user@img.queer.guide/a.jpg',
    ]) {
      expect(resolveNewsImage({ imageUrl })).toBeNull();
    }
  });
});
