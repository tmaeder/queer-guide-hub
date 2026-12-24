import { useMutation } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export type CallContextType = 'group' | 'trip' | 'conversation';

/** Asks the `call-join` edge function for a RealtimeKit token. Members only. */
export function useCallToken() {
  return useMutation({
    mutationFn: async (vars: { contextType: CallContextType; contextId: string }) => {
      const { data, error } = await supabase.functions.invoke<{ token: string }>('call-join', {
        body: { context_type: vars.contextType, context_id: vars.contextId },
      });
      if (error) throw error;
      if (!data?.token) throw new Error('No call token returned');
      return data.token;
    },
  });
}
