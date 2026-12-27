import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';

/** 'all' = every accepted friend; also what a member who never chose gets. */
export type SosAudience = 'all' | 'chosen';

interface SosContactState {
  audience: SosAudience;
  /** Marked people. May include someone whose friend request is still open. */
  contactIds: string[];
}

export const SOS_SETTINGS_PATH = '/settings/security?field=sos';

const key = (userId: string | undefined) => ['sos-contacts', userId] as const;

async function fetchSosContacts(userId: string): Promise<SosContactState> {
  const [settings, contacts] = await Promise.all([
    supabase.from('sos_settings').select('audience').eq('user_id', userId).maybeSingle(),
    supabase
      .from('sos_trusted_contacts')
      .select('contact_id')
      .eq('user_id', userId)
      .eq('active', true),
  ]);
  if (settings.error) throw settings.error;
  if (contacts.error) throw contacts.error;
  return {
    audience: settings.data?.audience === 'chosen' ? 'chosen' : 'all',
    contactIds: (contacts.data ?? []).map((c) => c.contact_id),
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
    mutationFn: async (
      change: { contactId: string; on: boolean } | { audience: SosAudience },
    ): Promise<void> => {
      const { error } =
        'audience' in change
          ? await supabase.rpc('sos_audience_set', { p_audience: change.audience })
          : await supabase.rpc('sos_contact_set', {
              p_contact: change.contactId,
              p_on: change.on,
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
    /** Undefined until loaded, and after a failed load: never guess "all". */
    audience: query.data?.audience,
    contactIds: query.data?.contactIds ?? [],
    isError: query.isError,
    refetch: query.refetch,
    saving: write.isPending,
    setContact: (contactId: string, on: boolean) => write.mutate({ contactId, on }),
    setAudience: (audience: SosAudience) => write.mutate({ audience }),
  };
}

/**
 * Asked once a friendship is accepted, or a request is sent. The friendship is
 * already saved by then, so ignoring the question costs nothing.
 */
export function useSosFriendPrompt() {
  const { audience, contactIds, setContact } = useSosContacts();
  const { toast } = useToast();
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();

  return useCallback(
    (friendId: string, when: 'accepted' | 'requested') => {
      if (!audience || contactIds.includes(friendId)) return;
      if (audience === 'all') {
        if (when === 'requested') return;
        toast({
          title: t('sos.contacts.promptAllTitle', 'Your SOS goes to all your friends'),
          description: t('sos.contacts.promptAllBody', 'This now includes your new friend.'),
          action: {
            label: t('sos.contacts.choose', 'Choose contacts'),
            onClick: () => navigate(SOS_SETTINGS_PATH),
          },
          duration: 12_000,
        });
        return;
      }
      toast({
        title: t('sos.contacts.promptTitle', 'Alert this person if you send an SOS?'),
        description:
          when === 'requested'
            ? t('sos.contacts.promptPendingBody', 'Applies once they accept your request.')
            : t('sos.contacts.promptBody', 'They will be told that you chose them.'),
        action: {
          label: t('sos.contacts.promptYes', 'Yes, alert them'),
          onClick: () => setContact(friendId, true),
        },
        duration: 12_000,
      });
    },
    [audience, contactIds, navigate, setContact, t, toast],
  );
}
