import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { deletePrivateImage } from '@/lib/privateImageStorage';
import { useToast } from '@/hooks/use-toast';

export type AlbumVisibility = 'members' | 'friends' | 'matches' | 'private';
/** 'dating' folders live on the 18+ dating tab and follow dating access rules. */
export type AlbumContext = 'profile' | 'dating';

export interface PhotoAlbum {
  id: string;
  user_id: string;
  name: string;
  visibility: AlbumVisibility;
  context: AlbumContext;
  display_order: number;
}

export interface AlbumShare {
  grantee_id: string;
  username: string | null;
  display_name: string | null;
}

/**
 * A member's picture folders. RLS returns only the folders this viewer may
 * see (owner, audience, or a share), so visitors get exactly their view.
 */
export function usePhotoAlbums(userId: string, context: AlbumContext = 'profile') {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const key = ['photo-albums', userId, context];
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['user-photos', userId] });
  };
  const onError = (error: Error) =>
    toast({ title: 'Something went wrong', description: error.message, variant: 'destructive' });

  const { data: albums = [] } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await untypedFrom('user_photo_albums')
        .select('id, user_id, name, visibility, context, display_order')
        .eq('user_id', userId)
        .eq('context', context)
        .order('display_order')
        .order('created_at');
      if (error) throw error;
      return (data ?? []) as unknown as PhotoAlbum[];
    },
    enabled: !!userId,
  });

  const createAlbum = useMutation({
    mutationFn: async ({ name, visibility }: { name: string; visibility: AlbumVisibility }) => {
      const { data, error } = await untypedFrom('user_photo_albums')
        .insert({
          user_id: userId,
          name: name.trim(),
          visibility,
          context,
          display_order: albums.length,
        })
        .select('id')
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: invalidate,
    onError,
  });

  const updateAlbum = useMutation({
    mutationFn: async ({
      id,
      ...patch
    }: {
      id: string;
      name?: string;
      visibility?: AlbumVisibility;
    }) => {
      const { error } = await untypedFrom('user_photo_albums')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError,
  });

  /** Deletes the folder AND its photos (files first, then rows via cascade). */
  const deleteAlbum = useMutation({
    mutationFn: async (id: string) => {
      const { data: photos, error: readError } = await untypedFrom('user_photos')
        .select('storage_path')
        .eq('album_id', id);
      if (readError) throw readError;
      for (const p of (photos ?? []) as { storage_path: string }[]) {
        await deletePrivateImage('user-photos', p.storage_path);
      }
      const { error } = await untypedFrom('user_photo_albums').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError,
  });

  return { albums, createAlbum, updateAlbum, deleteAlbum };
}

/** Who a folder is unlocked for. Owner only (RLS). */
export function useAlbumShares(albumId: string | null) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const key = ['photo-album-shares', albumId];
  const onError = (error: Error) =>
    toast({ title: 'Something went wrong', description: error.message, variant: 'destructive' });

  const { data: shares = [] } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await untypedFrom('user_photo_album_shares')
        .select('grantee_id')
        .eq('album_id', albumId as string);
      if (error) throw error;
      const ids = ((data ?? []) as { grantee_id: string }[]).map((r) => r.grantee_id);
      if (!ids.length) return [];
      const { data: people } = await supabase
        .from('profiles')
        .select('user_id, username, display_name')
        .in('user_id', ids);
      const byId = new Map((people ?? []).map((p) => [p.user_id, p]));
      return ids.map((id) => ({
        grantee_id: id,
        username: byId.get(id)?.username ?? null,
        display_name: byId.get(id)?.display_name ?? null,
      })) as AlbumShare[];
    },
    enabled: !!albumId,
  });

  /** Unlock for a member by username. Throws a readable error if none matches. */
  const addShare = useMutation({
    mutationFn: async (username: string) => {
      const handle = username.trim().replace(/^@/, '').toLowerCase();
      const { data: person } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('username', handle)
        .maybeSingle();
      if (!person) throw new Error(`No member called @${handle}.`);
      const { error } = await untypedFrom('user_photo_album_shares').insert({
        album_id: albumId,
        grantee_id: person.user_id,
      });
      if (error && error.code !== '23505') throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
    onError,
  });

  const removeShare = useMutation({
    mutationFn: async (granteeId: string) => {
      const { error } = await untypedFrom('user_photo_album_shares')
        .delete()
        .eq('album_id', albumId as string)
        .eq('grantee_id', granteeId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
    onError,
  });

  return { shares, addShare, removeShare };
}
