import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { listOwnDevices, revokeOwnDevice } from '@/lib/e2ee/session';

/**
 * The signed-in user's end-to-end encryption devices (one per browser), with
 * remove.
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

  // "Sign out everywhere else" lives in useSignOutEverywhereElse (useAccountSecurity).
  return { list, revoke };
}
