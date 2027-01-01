import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';

export interface BodyProfile {
  user_id: string;
  body_pictogram_key: string | null;
  body_type: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  size_top: string | null;
  size_bottom: string | null;
  size_shoe: string | null;
  size_underwear: string | null;
  visibility: 'private' | 'members';
}

type SizeField = 'size_top' | 'size_bottom' | 'size_shoe' | 'size_underwear';
/** Sizes are present on your own row only. */
export type SharedBodyProfile = Omit<BodyProfile, SizeField> &
  Partial<Pick<BodyProfile, SizeField>>;

export type BodyProfilePatch = Partial<Omit<BodyProfile, 'user_id'>>;

const key = (userId: string | undefined) => ['body-profile', userId] as const;

/** What another member's profile may show. Sizes are for the owner's shop filter only. */
const SHARED_COLUMNS = 'user_id, body_pictogram_key, body_type, height_cm, weight_kg, visibility';

/** Own row, or another member's row when they set visibility to members (RLS decides);
 *  another member's row comes without clothing sizes. */
export function useBodyProfile(userId: string | undefined) {
  const { user } = useAuth();
  const own = !!userId && userId === user?.id;
  return useQuery({
    queryKey: [...key(userId), own ? 'own' : 'shared'],
    enabled: !!userId,
    queryFn: async (): Promise<SharedBodyProfile | null> => {
      const { data, error } = await untypedFrom('user_body_profile')
        .select(own ? '*' : SHARED_COLUMNS)
        .eq('user_id', userId!)
        .maybeSingle();
      if (error) throw error;
      return (data as SharedBodyProfile | null) ?? null;
    },
  });
}

export function useSaveBodyProfile() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (patch: BodyProfilePatch) => {
      if (!user) throw new Error('not signed in');
      const { error } = await untypedFrom('user_body_profile').upsert(
        { user_id: user.id, ...patch, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' },
      );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key(user?.id) }),
  });
}
