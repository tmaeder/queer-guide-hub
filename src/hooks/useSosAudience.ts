import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useFriendProfiles } from '@/hooks/useFriendProfiles';
import { useSosContacts } from '@/hooks/useSosContacts';
import { useUserRelationships } from '@/hooks/useUserRelationships';

/** Who an SOS reaches, and the sentence that says so before it is sent. */
export function useSosAudience() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { getFriends, hasLoaded, error, refetch } = useUserRelationships();
  const { reaches, loaded } = useSosContacts();

  const friendIds = getFriends().map((f) =>
    f.user_id === user?.id ? f.target_user_id : f.user_id,
  );
  // Until the choice is known everyone counts, so the SOS button stays usable: the
  // server picks the recipients, and a failed load must not block an SOS.
  const recipientIds = friendIds.filter(reaches);
  const everyone = recipientIds.length === friendIds.length;
  const profiles = useFriendProfiles(recipientIds, !everyone);

  const names = recipientIds
    .map(
      (id) =>
        profiles.find((p) => p.user_id === id)?.display_name || t('common.unknown', 'Unknown'),
    )
    .join(', ');
  const confirmText = everyone
    ? t('sos.confirmBody', { count: friendIds.length })
    : t('sos.contacts.confirmChosen', {
        names,
        defaultValue: 'This alerts {{names}} right away. Your location is shared if available.',
      });

  return { friendIds, recipientIds, confirmText, hasLoaded, loaded, error, refetch };
}
