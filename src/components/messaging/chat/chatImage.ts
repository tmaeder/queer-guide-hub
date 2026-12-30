import { supabase } from '@/integrations/supabase/client';
import { signPrivateImage } from '@/lib/privateImageStorage';
import { decryptBlob } from '@/lib/e2ee/crypto';
import { useQuery } from '@tanstack/react-query';
import type { Message } from '@/hooks/useMessaging';

export interface ChatImageAttachment {
  /** Path in the private user-photos bucket (current messages). */
  path?: string;
  bucket?: 'chat-private';
  objectId?: string;
  /** Direct URL (older shape). */
  url?: string;
  /** File key for an end-to-end encrypted image; the stored bytes are ciphertext. */
  key?: string;
  width?: number;
  height?: number;
}

/** Extract the first image attachment from a message, if any. */
export function imageAttachment(message: Message): ChatImageAttachment | null {
  const first = message.attachments?.[0];
  if (!first || typeof first !== 'object') return null;
  const a = first as {
    url?: unknown;
    path?: unknown;
    bucket?: unknown;
    object_id?: unknown;
    key?: unknown;
    width?: unknown;
    height?: unknown;
  };
  const path = typeof a.path === 'string' ? a.path : undefined;
  const url = typeof a.url === 'string' ? a.url : undefined;
  if (!path && !url) return null;
  return {
    path,
    bucket: a.bucket === 'chat-private' ? a.bucket : undefined,
    objectId: typeof a.object_id === 'string' ? a.object_id : undefined,
    url,
    key: typeof a.key === 'string' ? a.key : undefined,
    width: typeof a.width === 'number' ? a.width : undefined,
    height: typeof a.height === 'number' ? a.height : undefined,
  };
}

/**
 * Viewable URL for a chat image. Private images are signed on demand (storage
 * RLS lets conversation participants read them); signed URLs last 1 h and are
 * cached for 50 min. Encrypted images (with `key`) are downloaded, decrypted in
 * the browser and shown from a local blob URL, kept for the session.
 */
export function useChatImageSrc(image: ChatImageAttachment): string | undefined {
  const { data } = useQuery({
    queryKey: ['chat-image-url', image.bucket ?? 'user-photos', image.path, !!image.key],
    enabled: !!image.path,
    staleTime: image.key ? Infinity : 50 * 60 * 1000,
    gcTime: image.key ? Infinity : undefined,
    queryFn: async () => {
      let signed: string;
      if (image.bucket === 'chat-private') {
        const { data, error } = await supabase.storage
          .from(image.bucket)
          .createSignedUrl(image.path!, 3600);
        if (error) throw error;
        signed = data.signedUrl;
      } else {
        signed = await signPrivateImage('user-photos', image.path!);
      }
      if (!image.key) return signed;
      const res = await fetch(signed);
      if (!res.ok) throw new Error(`chat image ${res.status}`);
      const plain = await decryptBlob(new Uint8Array(await res.arrayBuffer()), image.key);
      return URL.createObjectURL(new Blob([plain], { type: 'image/webp' }));
    },
  });
  return image.path ? data : image.url;
}
