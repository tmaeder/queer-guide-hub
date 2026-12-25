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

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = src;
  });
}

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Share of the crop the face box should fill. */
export const FACE_FILL = 0.55;

/**
 * Square crop around a detected face: the face fills ~55% of the side and
 * sits slightly above center (head room under the chin reads better in a
 * circle). Clamped to the image, so a face near an edge still crops validly.
 */
export function frameFace(face: FaceBox, imageWidth: number, imageHeight: number): PixelCrop {
  const side = Math.min(Math.max(face.width, face.height) / FACE_FILL, imageWidth, imageHeight);
  const centerX = face.x + face.width / 2;
  const centerY = face.y + face.height / 2 + side * 0.05;
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  return {
    x: Math.round(clamp(centerX - side / 2, imageWidth - side)),
    y: Math.round(clamp(centerY - side / 2, imageHeight - side)),
    width: Math.round(side),
    height: Math.round(side),
  };
}

/** The image as react-easy-crop sees it: rotated around its center. */
export function rotatedSource(
  img: HTMLImageElement,
  rotation: number,
): HTMLImageElement | HTMLCanvasElement {
  if (rotation % 360 === 0) return img;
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
  return rotated;
}

/** Draws `crop` of `source` into a square canvas of `size` px. */
export function drawCrop(
  canvas: HTMLCanvasElement,
  source: HTMLImageElement | HTMLCanvasElement,
  crop: PixelCrop,
  size: number,
): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  canvas.width = size;
  canvas.height = size;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, size, size);
  return true;
}

/**
 * Crops `src` (an object URL) to `crop` (pixel coords from react-easy-crop)
 * and resizes to a 512×512 webp blob.
 */
export async function cropToAvatarBlob(src: string, crop: PixelCrop, rotation = 0): Promise<Blob> {
  const img = await loadImage(src);
  const canvas = document.createElement('canvas');
  if (!canvas.getContext('2d')) throw new Error('Canvas not supported');
  drawCrop(canvas, rotatedSource(img, rotation), crop, AVATAR_SIZE);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode image'))),
      'image/webp',
      0.85,
    );
  });
}
