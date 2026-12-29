import { useAuth } from '@/hooks/useAuth';
import { useSosContacts } from '@/hooks/useSosContacts';
import { useUserRelationships } from '@/hooks/useUserRelationships';

/** How many friends there are and how many of them an SOS reaches. */
export function useSosCount() {
  const { user } = useAuth();
  const { getFriends, hasLoaded } = useUserRelationships();
  const { loaded, reaches } = useSosContacts();
  const friendIds = getFriends().map((f) =>
    f.user_id === user?.id ? f.target_user_id : f.user_id,
  );
  return {
    ready: hasLoaded && loaded,
    total: friendIds.length,
    on: friendIds.filter(reaches).length,
  };
}
