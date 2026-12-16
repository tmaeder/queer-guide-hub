import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preparePhotoFile } from '../imageCrop';

const convert = vi.hoisted(() => vi.fn());
vi.mock('heic-to/csp', () => ({ heicTo: convert }));

beforeEach(() => {
  convert.mockReset();
  convert.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
});

describe('preparePhotoFile', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])(
    'keeps %s photos unchanged without loading the HEIC decoder',
    async (type) => {
      const file = new File(['original'], 'photo', { type });
      expect(await preparePhotoFile(file)).toBe(file);
      expect(convert).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['camera.heic', 'image/heic'],
    ['camera.heif', 'image/heif'],
    ['camera.HEIC', ''],
    ['camera.HEIF', 'application/octet-stream'],
    ['camera', 'image/heic-sequence'],
  ])('converts %s (%s) into a JPEG file', async (name, type) => {
    const file = new File(['heic'], name, { type, lastModified: 100 });
    const result = await preparePhotoFile(file);
    expect(convert).toHaveBeenCalledWith({ blob: file, type: 'image/jpeg', quality: 0.9 });
    expect(result.name).toBe('camera.jpg');
    expect(result.type).toBe('image/jpeg');
    expect(result.lastModified).toBe(100);
    expect(result.size).toBe(4);
  });

  it('reports a decoder failure instead of returning an unreadable photo', async () => {
    convert.mockRejectedValue(new Error('Invalid HEIC data'));
    await expect(preparePhotoFile(new File(['bad'], 'photo.heic'))).rejects.toThrow(
      'Invalid HEIC data',
    );
  });
});
