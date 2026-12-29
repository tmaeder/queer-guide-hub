import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ErrorState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useAuth } from '@/hooks/useAuth';
import { useFriendProfiles } from '@/hooks/useFriendProfiles';
import { useSosContacts } from '@/hooks/useSosContacts';
import { useUserRelationships } from '@/hooks/useUserRelationships';

const SEARCH_FROM = 10;

/** Every friend with a switch: on means they get the member's SOS. */
export function SosContactList() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const rel = useUserRelationships();
  const { loaded, isError, refetch, saving, reaches, setContact } = useSosContacts();
  const [search, setSearch] = useState('');

  const friendIds = rel
    .getFriends()
    .map((f) => (f.user_id === user?.id ? f.target_user_id : f.user_id));
  const profiles = useFriendProfiles(friendIds);

  if (isError || rel.error) {
    return (
      <ErrorState
        title={t('sos.contacts.loadFailed', 'Could not load your SOS contacts.')}
        onRetry={() => {
          void refetch();
          void rel.refetch();
        }}
      />
    );
  }
  if (!loaded || !rel.hasLoaded) {
    return <TrackLoader label={t('sos.contacts.loading', 'Loading SOS contacts')} />;
  }
  if (friendIds.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('sos.noFriends', 'Add friends to use SOS')}
      </p>
    );
  }

  // By name only: a row must not jump away when it is switched.
  const people = friendIds
    .map((id) => {
      const profile = profiles.find((p) => p.user_id === id);
      return {
        id,
        name: profile?.display_name || t('common.unknown', 'Unknown'),
        avatar: profile?.avatar_url,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const needle = search.trim().toLowerCase();
  const shown = needle ? people.filter((p) => p.name.toLowerCase().includes(needle)) : people;

  return (
    <div className="flex flex-col gap-2">
      {!friendIds.some(reaches) && (
        <p role="status" className="text-sm font-medium">
          {t(
            'sos.contacts.nobody',
            'Nobody is chosen, so an SOS would reach no one. Choose at least one person.',
          )}
        </p>
      )}
      {people.length > SEARCH_FROM && (
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('sos.contacts.search', 'Search friends')}
          aria-label={t('sos.contacts.search', 'Search friends')}
        />
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((p) => (
          <li key={p.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-2.5">
              <Avatar style={{ height: 32, width: 32 }}>
                <AvatarImage src={p.avatar ?? undefined} alt="" />
                <AvatarFallback>{p.name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 truncate text-15 font-medium">{p.name}</span>
              <Switch
                checked={reaches(p.id)}
                disabled={saving}
                onCheckedChange={(on) => void setContact(p.id, on)}
                aria-label={t('sos.contacts.toggleLabel', {
                  name: p.name,
                  defaultValue: 'SOS contact: {{name}}',
                })}
              />
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t(
          'sos.contacts.notice',
          'When you switch someone on, they get a message, so they are prepared. They are not told when you switch them off.',
        )}
      </p>
    </div>
  );
}
