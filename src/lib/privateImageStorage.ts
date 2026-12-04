import { supabase } from '@/integrations/supabase/client';
import { blobToDataUrl } from './uploadImageToR2';

export async function uploadPrivateImage(bucket: string, path: string, file: Blob): Promise<void> {
  const { error } = await supabase.functions.invoke('private-images-r2', {
    body: { action: 'upload', bucket, path, dataUrl: await blobToDataUrl(file) },
  });
  if (error) throw error;
}

export async function signPrivateImage(
  bucket: string,
  path: string,
  expiresIn = 3600,
): Promise<string> {
  const { data, error } = await supabase.functions.invoke('private-images-r2', {
    body: { action: 'sign', bucket, path, expiresIn },
  });
  if (error) throw error;
  if (!data?.url) throw new Error('Missing private image URL');
  return data.url;
}

export async function deletePrivateImage(bucket: string, path: string): Promise<void> {
  const { error } = await supabase.functions.invoke('private-images-r2', {
    body: { action: 'delete', bucket, path },
  });
  if (error) throw error;
}

/** Mixed media keeps documents, audio and video in their existing storage. */
export async function uploadStoredFile(bucket: string, path: string, file: Blob): Promise<void> {
  if (file.type.startsWith('image/')) return uploadPrivateImage(bucket, path, file);
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type || undefined });
  if (error) throw error;
}

export async function signStoredFile(
  bucket: string,
  path: string,
  mimeType: string | null | undefined,
  expiresIn = 3600,
): Promise<string> {
  if (mimeType?.startsWith('image/')) return signPrivateImage(bucket, path, expiresIn);
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data.signedUrl;
}

export async function deleteStoredFile(
  bucket: string,
  path: string,
  mimeType: string | null | undefined,
): Promise<void> {
  if (mimeType?.startsWith('image/')) return deletePrivateImage(bucket, path);
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw error;
}
