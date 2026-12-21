/**
 * On-device photo check for profile pictures. The image never leaves the
 * device for this: NSFW.js runs on TensorFlow.js (WebGL, no WebAssembly, so the
 * CSP needs no 'wasm-unsafe-eval') and its MobileNetV2 model ships inside the
 * npm package, so nothing is fetched from a third party either.
 *
 * Advisory only: the caller warns and lets the member continue. A check that
 * runs in the browser can be bypassed, so it must never be the enforcement.
 *
 * Imported lazily (`import('@/lib/photoCheck')`): TF.js plus the model is a few
 * MB and only someone uploading a photo should pay for it.
 */
import type { NSFWJS } from 'nsfwjs/core';

/**
 * Porn + Hentai at or above this counts as explicit. 'Sexy' (underwear,
 * shirtless) is deliberately NOT counted: on this platform that is an ordinary
 * profile photo, and warning on it would teach people to ignore the warning.
 */
export const EXPLICIT_THRESHOLD = 0.7;

export interface PhotoCheck {
  explicit: boolean;
  /** Porn + Hentai probability, 0..1. */
  explicitScore: number;
}

let model: Promise<NSFWJS> | null = null;

/** Start loading the model early (e.g. when the crop screen opens). */
export function preloadPhotoCheck(): Promise<NSFWJS> {
  model ??= (async () => {
    await import('@tensorflow/tfjs');
    // `nsfwjs/core` + one model definition: the plain `nsfwjs` entry bundles
    // all three models (~40 MB of chunks) though only MobileNetV2 is used.
    const [{ load }, { MobileNetV2Model }] = await Promise.all([
      import('nsfwjs/core'),
      import('nsfwjs/models/mobilenet_v2'),
    ]);
    return load('MobileNetV2', { modelDefinitions: [MobileNetV2Model] });
  })();
  // A failed load must be retryable, not cached forever.
  model.catch(() => {
    model = null;
  });
  return model;
}

export function explicitScore(predictions: { className: string; probability: number }[]) {
  return predictions
    .filter((p) => p.className === 'Porn' || p.className === 'Hentai')
    .reduce((sum, p) => sum + p.probability, 0);
}

export async function checkPhoto(blob: Blob): Promise<PhotoCheck> {
  const m = await preloadPhotoCheck();
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const score = explicitScore(await m.classify(canvas));
    return { explicit: score >= EXPLICIT_THRESHOLD, explicitScore: score };
  } finally {
    bitmap.close();
  }
}
