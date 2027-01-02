import { describe, expect, it } from 'vitest';
import { tagOgImage } from './detail';

const img = 'https://img.queer.guide/tag-images/abc.jpg';

describe('tagOgImage', () => {
  it('uses the term photo', () => {
    expect(tagOgImage({ image_url: img })).toBe(img);
  });
  it('keeps the site card for adult terms and explicit images', () => {
    expect(tagOgImage({ image_url: img, is_adult: true })).toBeNull();
    expect(tagOgImage({ image_url: img, image_explicit: true })).toBeNull();
  });
  it('keeps the site card when there is no usable https url', () => {
    expect(tagOgImage({ image_url: null })).toBeNull();
    expect(tagOgImage({ image_url: 'http://x/y.jpg' })).toBeNull();
    expect(
      tagOgImage({
        image_url:
          'https://img.queer.guide/tag-images/ae8b476c64c6512f538722e4a4791086a86840457921554c7f229bc1dec850b9.jpg',
      }),
    ).toBeNull();
    expect(tagOgImage(null)).toBeNull();
  });
});
