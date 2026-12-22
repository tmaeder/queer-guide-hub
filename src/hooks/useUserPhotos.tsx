import {
  uploadPrivateImage,
  signPrivateImage,
  deletePrivateImage,
} from '@/lib/privateImageStorage';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

// Module-scoped so its identity is stable: PhotoGallery lists it as an effect
// dependency, and a per-render function re-ran that effect (and its setState)
// forever, pinning the main thread on every profile page.
async function getSignedPhotoUrl(storagePath: string, expiresIn: number = 3600) {
  return signPrivateImage('user-photos', storagePath, expiresIn).catch(() => null);
}

export interface UserPhoto {
  id: string;
  user_id: string;
  filename: string;
  caption?: string;
  storage_path: string;
  file_size?: number;
  content_type?: string;
  is_profile_picture: boolean;
  display_order: number;
  is_public?: boolean;
  /** Folder (user_photo_albums); null = loose photo, governed by is_public. */
  album_id?: string | null;
  /** Labels from the on-device photo check (src/lib/photoCheck.ts). */
  content_labels?: string[];
  has_face?: boolean | null;
  created_at: string;
  updated_at: string;
}

export function useUserPhotos(userId: string) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: photos, isLoading } = useQuery({
    queryKey: ['user-photos', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_photos')
        .select('*')
        .eq('user_id', userId)
        .order('display_order', { ascending: true });

      if (error) throw error;
      return data as UserPhoto[];
    },
    enabled: !!userId,
  });

  const uploadPhoto = useMutation({
    mutationFn: async ({
      file,
      caption,
      albumId = null,
    }: {
      file: File;
      caption?: string;
      albumId?: string | null;
    }) => {
      // Same on-device check as profile pictures: an explicit photo is
      // labelled for viewers' filters, never refused. A failed check uploads
      // unlabelled.
      const check = await import('@/lib/photoCheck')
        .then((m) => m.checkPhoto(file))
        .catch(() => null);
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `${userId}/${fileName}`;

      // Upload file to storage
      await uploadPrivateImage('user-photos', filePath, file);

      // Save metadata to database
      const { data, error } = await supabase
        .from('user_photos')
        .insert({
          user_id: userId,
          filename: file.name,
          caption,
          storage_path: filePath,
          file_size: file.size,
          content_type: file.type,
          display_order: (photos?.length || 0) + 1,
          album_id: albumId,
          content_labels: check?.explicit ? ['porn'] : [],
          has_face: check?.face ?? null,
        } as never)
        .select()
        .single();

      if (error) {
        await deletePrivateImage('user-photos', filePath);
        throw error;
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-photos', userId] });
      toast({
        title: 'Photo uploaded',
        description: 'Your photo has been added to your gallery.',
      });
    },
    onError: (error) => {
      toast({
        title: 'Upload failed',
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  const deletePhoto = useMutation({
    mutationFn: async (photoId: string) => {
      const photo = photos?.find((p) => p.id === photoId);
      if (!photo) throw new Error('Photo not found');

      // Delete from storage
      await deletePrivateImage('user-photos', photo.storage_path);

      // Delete from database
      const { error } = await supabase.from('user_photos').delete().eq('id', photoId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-photos', userId] });
      toast({
        title: 'Photo deleted',
        description: 'Photo has been removed from your gallery.',
      });
    },
    onError: (error) => {
      toast({
        title: 'Delete failed',
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  const updateCaption = useMutation({
    mutationFn: async ({ photoId, caption }: { photoId: string; caption: string }) => {
      const { error } = await supabase.from('user_photos').update({ caption }).eq('id', photoId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-photos', userId] });
      toast({
        title: 'Caption updated',
        description: 'Photo caption has been updated.',
      });
    },
    onError: (error) => {
      toast({
        title: 'Update failed',
        description: error.message,
        variant: 'destructive',
      });
    },
  });

  const movePhoto = useMutation({
    mutationFn: async ({ photoId, albumId }: { photoId: string; albumId: string | null }) => {
      const { error } = await supabase
        .from('user_photos')
        .update({ album_id: albumId } as never)
        .eq('id', photoId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['user-photos', userId] }),
    onError: (error) =>
      toast({ title: 'Move failed', description: error.message, variant: 'destructive' }),
  });

  return {
    photos,
    movePhoto,
    isLoading,
    uploadPhoto,
    deletePhoto,
    updateCaption,
    getSignedPhotoUrl,
  };
}
