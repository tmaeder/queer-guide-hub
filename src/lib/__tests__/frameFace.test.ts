import { describe, expect, it } from 'vitest';
import { FACE_FILL, frameFace } from '@/lib/imageCrop';

describe('frameFace', () => {
  it('frames a centered face so it fills ~55% of a square crop', () => {
    const crop = frameFace({ x: 450, y: 450, width: 110, height: 110 }, 1000, 1000);
    expect(crop.width).toBe(crop.height);
    expect(crop.width).toBe(Math.round(110 / FACE_FILL));
    // Face center sits slightly above the crop center.
    const faceCenterY = 505;
    expect(crop.y + crop.height / 2).toBeGreaterThan(faceCenterY);
    expect(crop.x + crop.width / 2).toBeCloseTo(505, 0);
  });

  it('keeps a face near the edge inside the image', () => {
    const crop = frameFace({ x: 0, y: 0, width: 100, height: 120 }, 800, 600);
    expect(crop.x).toBe(0);
    expect(crop.y).toBe(0);
    expect(crop.x + crop.width).toBeLessThanOrEqual(800);
    expect(crop.y + crop.height).toBeLessThanOrEqual(600);
  });

  it('never exceeds the shorter image side for a face that fills the photo', () => {
    const crop = frameFace({ x: 50, y: 0, width: 500, height: 600 }, 600, 600);
    expect(crop.width).toBe(600);
    expect(crop).toMatchObject({ x: 0, y: 0 });
  });
});
