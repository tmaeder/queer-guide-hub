import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

/** Settings → Security scrolls to the SOS contacts for this field. */
export const SOS_SETTINGS_PATH = '/settings/security?field=sos';

interface SosContactState {
  /** What applies to a friend without a mark: 'all' alerts them, 'chosen' does not. */
  audience: 'all' | 'chosen';
  /** Friend id → switched on or off. */
  marks: Map<string, boolean>;
}

const key = (userId: string | undefined) => ['sos-contacts', userId] as const;

async function fetchSosContacts(userId: string): Promise<SosContactState> {
  const [settings, contacts] = await Promise.all([
    supabase.from('sos_settings').select('audience').eq('user_id', userId).maybeSingle(),
    supabase.from('sos_trusted_contacts').select('contact_id, active').eq('user_id', userId),
  ]);
  if (settings.error) throw settings.error;
  if (contacts.error) throw contacts.error;
  return {
    audience: settings.data?.audience === 'chosen' ? 'chosen' : 'all',
    marks: new Map((contacts.data ?? []).map((c) => [c.contact_id, c.active])),
  };
}

/** Who the member's SOS reaches. The server decides again when an SOS is sent. */
export function useSosContacts() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: key(user?.id),
    enabled: !!user,
    queryFn: () => fetchSosContacts(user!.id),
  });

  const write = useMutation({
    mutationFn: async ({ contactId, on }: { contactId: string; on: boolean }) => {
      const { error } = await supabase.rpc('sos_recipient_set', {
        p_contact: contactId,
        p_on: on,
      });
      if (error) throw error;
    },
    onError: () =>
      toast({
        title: t('sos.contacts.saveFailed', 'Could not save your SOS contacts.'),
        variant: 'destructive',
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: key(user?.id) }),
  });

  return {
    loaded: query.isSuccess,
    isError: query.isError,
    refetch: query.refetch,
    saving: write.isPending,
    /** Until loaded this says yes, like the server does for a member without a choice. */
    reaches: (friendId: string) =>
      query.data?.marks.get(friendId) ?? query.data?.audience !== 'chosen',
    /** False if it could not be saved; the member has been told. */
    setContact: (contactId: string, on: boolean): Promise<boolean> =>
      write.mutateAsync({ contactId, on }).then(
        () => true,
        () => false,
      ),
  };
}
