import { describe, expect, it } from 'vitest';
import { isImageUrl } from '../imageUrl';

describe('isImageUrl', () => {
  it('reads the field name, the file type and known image hosts', () => {
    expect(isImageUrl('https://x.test/a', 'logo_url')).toBe(true);
    expect(isImageUrl('https://cdn.test/p/photo.JPG')).toBe(true);
    expect(isImageUrl('https://img.queer.guide/abc')).toBe(true);
  });
  it('leaves ordinary links alone', () => {
    expect(isImageUrl('https://dtshotel.com.au/')).toBe(false);
    expect(isImageUrl('https://instagram.com/chueca')).toBe(false);
    expect(isImageUrl('https://x.test/a', 'website')).toBe(false);
  });
});
