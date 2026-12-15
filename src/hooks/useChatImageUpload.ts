import { uploadPrivateImage } from '@/lib/privateImageStorage';
import { encryptBlob } from '@/lib/e2ee/crypto';
import { useState, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { MAX_SOURCE_BYTES, preparePhotoFile } from '@/lib/imageCrop';

/** Longest edge of the uploaded image; keeps chat photos light. */
const MAX_EDGE = 1600;

export interface ChatImage {
  /** Storage path in the private user-photos bucket; what the message stores. */
  path: string;
  /** Local object URL of the plaintext, for the composer preview only. */
  url: string;
  /** AES-256-GCM file key; travels inside the encrypted message payload. */
  key: string;
  width: number;
  height: number;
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
 * Downscale to a max longest-edge webp blob. The original never leaves the
 * device — mirrors the avatar crop pipeline (src/lib/imageCrop.ts), just
 * aspect-preserving instead of a square crop.
 */
async function downscaleToWebp(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
    const width = Math.round(img.width * scale);
    const height = Math.round(img.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Could not encode image'))),
        'image/webp',
        0.85,
      );
    });
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Uploads a chat photo to the private `user-photos` bucket under
 * {uid}/chat-media/{conversationId}/{uuid}.webp. The first folder must be the
 * uploader (INSERT policy); conversation participants may read it (SELECT
 * policy), through signed URLs. Returns the path + intrinsic dimensions so the
 * bubble can reserve space and avoid layout shift.
 */
export function useChatImageUpload(conversationId: string) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [uploading, setUploading] = useState(false);

  const upload = useCallback(
    async (file: File): Promise<ChatImage | null> => {
      if (!user) return null;
      if (file.size > MAX_SOURCE_BYTES) {
        toast({ title: 'Image too large', description: 'Max 15 MB.', variant: 'destructive' });
        return null;
      }

      setUploading(true);
      try {
        const imageFile = await preparePhotoFile(file);
        if (!imageFile.type.startsWith('image/')) {
          toast({
            title: 'Unsupported file',
            description: 'Pick an image.',
            variant: 'destructive',
          });
          return null;
        }
        const { blob, width, height } = await downscaleToWebp(imageFile);
        // The server and CDN only ever hold ciphertext; the key rides in the
        // (end-to-end encrypted) message payload.
        const sealed = await encryptBlob(await blob.arrayBuffer());
        const filePath = `${user.id}/chat-media/${conversationId}/${crypto.randomUUID()}.bin`;
        await uploadPrivateImage(
          'user-photos',
          filePath,
          new Blob([sealed.bytes], { type: 'application/octet-stream' }),
        );
        return { path: filePath, url: URL.createObjectURL(blob), key: sealed.key, width, height };
      } catch (error) {
        console.error('Chat image upload failed:', error);
        toast({
          title: 'Upload failed',
          description: 'Could not send the image. Try again.',
          variant: 'destructive',
        });
        return null;
      } finally {
        setUploading(false);
      }
    },
    [conversationId, toast, user],
  );

  return { upload, uploading };
}
