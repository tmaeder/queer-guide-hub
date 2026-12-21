import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_SIZE, cropToAvatarBlob, preparePhotoFile } from '../imageCrop';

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

describe('cropToAvatarBlob', () => {
  const drawImage = vi.fn();
  const translate = vi.fn();
  const rotate = vi.fn();
  let canvases: HTMLCanvasElement[];

  beforeEach(() => {
    vi.clearAllMocks();
    canvases = [];
    vi.stubGlobal(
      'Image',
      class {
        width = 800;
        height = 600;
        onload: (() => void) | null = null;
        set src(_value: string) {
          this.onload?.();
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      if (!canvases.includes(this)) canvases.push(this);
      // `as never`: spyOn types against getContext's last (WebGPU) overload.
      return { drawImage, translate, rotate } as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['crop'], { type: 'image/webp' }));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('exports a 512px WebP with the selected crop', async () => {
    const result = await cropToAvatarBlob('blob:photo', { x: 20, y: 30, width: 400, height: 400 });
    expect(result.type).toBe('image/webp');
    expect(canvases[0].width).toBe(AVATAR_SIZE);
    expect(canvases[0].height).toBe(AVATAR_SIZE);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 20, 30, 400, 400, 0, 0, 512, 512);
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      'image/webp',
      0.85,
    );
    expect(rotate).not.toHaveBeenCalled();
  });

  it.each([
    [90, 600, 800],
    [180, 800, 600],
    [270, 600, 800],
  ])('crops from the rotated image at %s degrees', async (angle, width, height) => {
    await cropToAvatarBlob('blob:photo', { x: 10, y: 20, width: 300, height: 300 }, angle);
    const rotatedCanvas = canvases[1];
    expect(rotatedCanvas.width).toBe(width);
    expect(rotatedCanvas.height).toBe(height);
    expect(translate).toHaveBeenCalledWith(width / 2, height / 2);
    expect(rotate).toHaveBeenCalledWith((angle * Math.PI) / 180);
    expect(drawImage).toHaveBeenLastCalledWith(rotatedCanvas, 10, 20, 300, 300, 0, 0, 512, 512);
  });

  it('reports encoding failure', async () => {
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((callback) => callback(null));
    await expect(
      cropToAvatarBlob('blob:photo', { x: 0, y: 0, width: 100, height: 100 }),
    ).rejects.toThrow('Could not encode image');
  });
});
