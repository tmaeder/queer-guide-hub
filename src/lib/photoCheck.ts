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
import type { BlazeFaceModel } from '@tensorflow-models/blazeface';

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
  /** A face was found; null when face detection could not run. */
  face: boolean | null;
}

/**
 * BlazeFace, self-hosted under public/models/blazeface (Apache-2.0, from
 * TensorFlow Hub). The package's default URL is tfhub.dev, which the CSP's
 * connect-src does not allow, and the photo should not depend on Google anyway.
 */
export const BLAZEFACE_MODEL_URL = '/models/blazeface/model.json';
/** Minimum detection confidence that counts as a face. */
export const FACE_THRESHOLD = 0.85;

let model: Promise<NSFWJS> | null = null;
let faceModel: Promise<BlazeFaceModel> | null = null;

function loadFaceModel(): Promise<BlazeFaceModel> {
  faceModel ??= (async () => {
    await import('@tensorflow/tfjs');
    const blazeface = await import('@tensorflow-models/blazeface');
    return blazeface.load({ modelUrl: BLAZEFACE_MODEL_URL, scoreThreshold: FACE_THRESHOLD });
  })();
  faceModel.catch(() => {
    faceModel = null;
  });
  return faceModel;
}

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
  void loadFaceModel().catch(() => {});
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
    // Face detection is best-effort: a failure leaves `face` unknown rather
    // than failing the whole check.
    const face = await loadFaceModel()
      .then((f) => f.estimateFaces(canvas, false))
      .then((faces) => faces.length > 0)
      .catch(() => null);
    return { explicit: score >= EXPLICIT_THRESHOLD, explicitScore: score, face };
  } finally {
    bitmap.close();
  }
}

/** Longest side the face detector sees; BlazeFace works at 128px anyway. */
const FACE_SCAN_SIZE = 640;

/**
 * Largest face in the image, in the image's own pixel coordinates, or null
 * when none is found or detection cannot run. Used to auto-frame the avatar
 * editor; never blocks it.
 */
export async function findLargestFace(
  img: HTMLImageElement,
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const scale = Math.min(1, FACE_SCAN_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width || !canvas.height) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const faces = await (await loadFaceModel()).estimateFaces(canvas, false);
  let best: { x: number; y: number; width: number; height: number } | null = null;
  for (const face of faces) {
    const [x1, y1] = face.topLeft as [number, number];
    const [x2, y2] = face.bottomRight as [number, number];
    const box = {
      x: x1 / scale,
      y: y1 / scale,
      width: (x2 - x1) / scale,
      height: (y2 - y1) / scale,
    };
    if (
      box.width > 0 &&
      box.height > 0 &&
      (!best || box.width * box.height > best.width * best.height)
    ) {
      best = box;
    }
  }
  return best;
}
