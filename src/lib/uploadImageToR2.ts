import { supabase } from '@/integrations/supabase/client';

/**
 * Upload an image to Cloudflare R2 (served from img.queer.guide) via the
 * JWT-gated `upload-image-r2` edge function. Private images use privateImageStorage.
 *
 * `prefix` is the R2 key namespace and must be one the edge function allows
 * (e.g. 'tag-images', 'personalities', 'flyer-scans', 'feedback-screenshots').
 * Returns the public token-free URL.
 */
export async function uploadImageToR2(
  file: Blob,
  prefix: string,
  opts: { signal?: AbortSignal } = {},
): Promise<string> {
  const dataUrl = await blobToDataUrl(file);
  const { data, error } = await supabase.functions.invoke('upload-image-r2', {
    body: { dataUrl, prefix },
    signal: opts.signal,
  });
  if (error) throw error;
  const url = (data as { url?: string } | null)?.url;
  if (!url) throw new Error('upload-image-r2 returned no url');
  return url;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

/** Remove only an image owned by the authenticated uploader. */
export async function deletePublicImage(url: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.origin === 'https://img.queer.guide') {
    const { error } = await supabase.functions.invoke('upload-image-r2', {
      body: { action: 'delete', url },
    });
    if (error) throw error;
    return;
  }
  const base = new URL(
    import.meta.env.VITE_SUPABASE_URL || 'https://xqeacpakadqfxjxjcewc.supabase.co',
  );
  const match = parsed.pathname.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  if (parsed.origin !== base.origin || !match) throw new Error('Unrecognized image URL');
  const { error } = await supabase.storage.from(match[1]).remove([decodeURIComponent(match[2])]);
  if (error) throw error;
}
