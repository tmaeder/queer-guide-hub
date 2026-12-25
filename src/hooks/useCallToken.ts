import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';

export type CallContextType = 'group' | 'trip' | 'conversation';

/** Why call-join refused, so the UI can say something useful. */
export class CallJoinError extends Error {
  constructor(public code: 'call_full' | 'rate_limited' | 'unavailable') {
    super(code);
  }
}

/** Asks the `call-join` edge function for a RealtimeKit token. Members only. */
export function useCallToken() {
  return useMutation({
    mutationFn: async (vars: { contextType: CallContextType; contextId: string }) => {
      const { data, error } = await supabase.functions.invoke<{ token: string }>('call-join', {
        body: { context_type: vars.contextType, context_id: vars.contextId },
      });
      if (error) {
        // FunctionsHttpError carries the Response; read the error code from it.
        const res = (error as { context?: Response }).context;
        const code = res
          ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error
          : null;
        throw new CallJoinError(
          code === 'call_full' || code === 'rate_limited' ? code : 'unavailable',
        );
      }
      if (!data?.token) throw new CallJoinError('unavailable');
      return data.token;
    },
  });
}

/**
 * How many people are in this call right now (0 when nobody), from
 * call_room_status (members only). Refreshed every 20 s while the tab is open.
 */
export function useCallStatus(contextType: CallContextType, contextId: string) {
  return useQuery({
    queryKey: ['call-status', contextType, contextId],
    queryFn: async () => {
      const { data, error } = await untypedRpc<number | null>('call_room_status', {
        p_context_type: contextType,
        p_context_id: contextId,
      });
      if (error) throw new Error(error.message);
      return data ?? 0;
    },
    refetchInterval: 20_000,
    staleTime: 10_000,
  });
}
