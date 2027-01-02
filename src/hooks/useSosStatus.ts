import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

/** Where an SOS stands, as `sos_status` returns it. Names are null when they may not be shown. */
export interface SosStatus {
  /** False once it has ended, or after 7 days. */
  can_act: boolean;
  ok_at: string | null;
  contact_at: string | null;
  contact_me: boolean;
  contact_name: string | null;
  spoke_at: string | null;
  spoke_ok: boolean | null;
  spoke_me: boolean;
  spoke_name: string | null;
  resolved_at: string | null;
  /** Who was alerted. Only for the person who sent it. */
  people: (string | null)[] | null;
}

type SosAnswer = 'ok' | 'take' | 'talk_ok' | 'talk_help';

const POLL_MS = 15_000;

function answer(alertId: string, kind: SosAnswer) {
  if (kind === 'ok') return supabase.rpc('sos_report_ok', { p_alert: alertId });
  if (kind === 'take') return supabase.rpc('sos_take_contact', { p_alert: alertId });
  return supabase.rpc('sos_confirm_talk', { p_alert: alertId, p_ok: kind === 'talk_ok' });
}

/** The state of one SOS and the answers to it. Looks for news while it is open. */
export function useSosStatus(alertId: string | undefined) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['sos-status', user?.id, alertId],
    enabled: !!user && !!alertId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sos_status', { p_alert: alertId! });
      if (error) throw error;
      return data as unknown as SosStatus | null;
    },
    refetchInterval: (q) => (q.state.data?.can_act ? POLL_MS : false),
  });
  const write = useMutation({
    mutationFn: async (kind: SosAnswer) => {
      const { error } = await answer(alertId!, kind);
      if (error) throw error;
    },
    onError: () =>
      toast({
        title: t('sos.status.failed', 'That did not work. Please try again.'),
        variant: 'destructive',
      }),
    onSettled: () =>
      Promise.all(
        ['sos-status', 'sos-alert', 'sos-open'].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      ),
  });
  return {
    status: query.data,
    isError: query.isError,
    refetch: query.refetch,
    saving: write.isPending,
    send: (kind: SosAnswer) => write.mutate(kind),
  };
}

/** The member's own SOS of the last 24 hours that nobody has ended yet. */
export function useOpenSos() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ['sos-open', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sos_alerts')
        .select('id')
        .eq('sender_id', user!.id)
        .is('resolved_at', null)
        .gt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return data[0]?.id ?? null;
    },
  });
  return data ?? null;
}
