import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { listOwnDevices, revokeOwnDevice } from '@/lib/e2ee/session';

/**
 * The signed-in user's end-to-end encryption devices (one per browser), with
 * remove and "sign out everywhere else".
 */
export function useMessageDevices() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['message-devices', user?.id];

  const list = useQuery({
    queryKey: key,
    enabled: !!user,
    queryFn: () => listOwnDevices(user!.id),
  });

  const revoke = useMutation({
    mutationFn: (deviceId: string) => revokeOwnDevice(user!.id, deviceId),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  /**
   * Revoking a key alone does not stop a lost device that is still signed in:
   * it would just register a new key. So end those sessions too.
   */
  const removeAllOthers = useMutation({
    mutationFn: async () => {
      const others = (list.data ?? []).filter((d) => !d.thisDevice);
      for (const d of others) await revokeOwnDevice(user!.id, d.id);
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) throw error;
      return others.length;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  return { list, revoke, removeAllOthers };
}
