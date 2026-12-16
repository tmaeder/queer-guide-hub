/**
 * Client-side crop + resize for avatar uploads. The original file never
 * leaves the device — only the 512px webp square is uploaded.
 */

export interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const AVATAR_SIZE = 512;
/** Pre-resize cap — reject absurd originals before decoding. */
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

/** Decode iPhone photos locally so previews and recipients can read them. */
export async function preparePhotoFile(file: File): Promise<File> {
  if (!/^image\/hei[cf](?:-sequence)?$/i.test(file.type) && !/\.hei[cf]$/i.test(file.name)) {
    return file;
  }
  const { heicTo } = await import('heic-to/csp');
  const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 });
  return new File([jpeg], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', {
    type: 'image/jpeg',
    lastModified: file.lastModified,
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = src;
  });
}

/**
 * Crops `src` (an object URL) to `crop` (pixel coords from react-easy-crop)
 * and resizes to a 512×512 webp blob.
 */
export async function cropToAvatarBlob(src: string, crop: PixelCrop, rotation = 0): Promise<Blob> {
  const img = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  let source: HTMLImageElement | HTMLCanvasElement = img;
  if (rotation % 360 !== 0) {
    const radians = (rotation * Math.PI) / 180;
    const rotated = document.createElement('canvas');
    rotated.width = Math.round(
      Math.abs(Math.cos(radians) * img.width) + Math.abs(Math.sin(radians) * img.height),
    );
    rotated.height = Math.round(
      Math.abs(Math.sin(radians) * img.width) + Math.abs(Math.cos(radians) * img.height),
    );
    const rotatedContext = rotated.getContext('2d');
    if (!rotatedContext) throw new Error('Canvas not supported');
    rotatedContext.translate(rotated.width / 2, rotated.height / 2);
    rotatedContext.rotate(radians);
    rotatedContext.drawImage(img, -img.width / 2, -img.height / 2);
    source = rotated;
  }

  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode image'))),
      'image/webp',
      0.85,
    );
  });
}
