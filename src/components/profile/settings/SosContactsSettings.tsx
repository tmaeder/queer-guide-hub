import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/EmptyState';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Siren } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useAuth } from '@/hooks/useAuth';
import { fetchProfilesByUserIds } from '@/hooks/usePageFetchers';
import { useSosContacts, type SosAudience } from '@/hooks/useSosContacts';
import { useUserRelationships } from '@/hooks/useUserRelationships';

const SEARCH_FROM = 10;

interface Person {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
}

/** Settings → Security: who an SOS reaches, with every friend in one list. */
export function SosContactsSettings() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const ref = useRef<HTMLDivElement>(null);
  const { audience, contactIds, isError, refetch, saving, setContact, setAudience } =
    useSosContacts();
  const rel = useUserRelationships();
  const [search, setSearch] = useState('');

  const friendIds = rel
    .getFriends()
    .map((f) => (f.user_id === user?.id ? f.target_user_id : f.user_id))
    .sort();
  const { data: profiles = [] } = useQuery({
    queryKey: ['friend-profiles', user?.id, friendIds],
    enabled: !!user && friendIds.length > 0,
    queryFn: () => fetchProfilesByUserIds<Person>(friendIds),
  });

  const loaded = !!audience && rel.hasLoaded;
  const wanted = params.get('field') === 'sos';
  useEffect(() => {
    if (wanted && loaded) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [wanted, loaded]);

  const chosen = new Set(contactIds);
  const nameOf = (id: string) =>
    profiles.find((p) => p.user_id === id)?.display_name || t('common.unknown', 'Unknown');
  const people = friendIds
    .map((id) => ({
      id,
      name: nameOf(id),
      avatar: profiles.find((p) => p.user_id === id)?.avatar_url,
    }))
    .sort(
      (a, b) => Number(chosen.has(b.id)) - Number(chosen.has(a.id)) || a.name.localeCompare(b.name),
    );
  const chosenCount = people.filter((p) => chosen.has(p.id)).length;
  const needle = search.trim().toLowerCase();
  const shown = needle ? people.filter((p) => p.name.toLowerCase().includes(needle)) : people;

  const options: { value: SosAudience; label: string }[] = [
    {
      value: 'all',
      label: t('sos.contacts.audienceAll', {
        total: people.length,
        defaultValue: 'All friends ({{total}})',
      }),
    },
    {
      value: 'chosen',
      label: t('sos.contacts.audienceChosen', {
        total: chosenCount,
        defaultValue: 'Only chosen people ({{total}})',
      }),
    },
  ];

  return (
    <Card ref={ref} className="scroll-mt-28">
      <CardHeader>
        <CardTitle icon={Siren}>{t('sos.contacts.title', 'SOS contacts')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            'sos.contacts.description',
            'Who is alerted when you send an SOS. They get an alert on Queer Guide, with your location if your device shares it.',
          )}{' '}
          <LocalizedLink to="/sos" className="underline">
            {t('sos.howItWorks', 'How SOS works')}
          </LocalizedLink>
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isError || rel.error ? (
          <ErrorState
            title={t('sos.contacts.loadFailed', 'Could not load your SOS contacts.')}
            onRetry={() => {
              void refetch();
              void rel.refetch();
            }}
          />
        ) : !loaded ? (
          <TrackLoader label={t('sos.contacts.loading', 'Loading SOS contacts')} />
        ) : people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('sos.noFriends', 'Add friends to use SOS')}
          </p>
        ) : (
          <>
            <fieldset className="flex flex-col gap-2" disabled={saving}>
              <legend className="sr-only">{t('sos.contacts.title', 'SOS contacts')}</legend>
              {options.map((o) => (
                <label key={o.value} className="flex min-h-11 items-center gap-2.5 text-sm">
                  <input
                    type="radio"
                    name="sos-audience"
                    value={o.value}
                    checked={audience === o.value}
                    onChange={() => setAudience(o.value)}
                    className="h-4 w-4 accent-foreground"
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>
            {audience === 'chosen' && (
              <>
                {chosenCount === 0 && (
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
                <ul className="flex flex-col">
                  {shown.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center gap-2.5 border-b border-border py-2 last:border-b-0"
                    >
                      <Avatar style={{ height: 32, width: 32 }}>
                        <AvatarImage src={p.avatar ?? undefined} alt="" />
                        <AvatarFallback>{p.name.charAt(0).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                      <Switch
                        checked={chosen.has(p.id)}
                        disabled={saving}
                        onCheckedChange={(on) => setContact(p.id, on)}
                        aria-label={t('sos.contacts.toggleLabel', {
                          name: p.name,
                          defaultValue: 'SOS contact: {{name}}',
                        })}
                      />
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  {t(
                    'sos.contacts.notice',
                    'People you choose get a message, so they are prepared. They are not told when you remove them.',
                  )}
                </p>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
