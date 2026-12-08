import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Globe, Trash2 } from '@/components/icons';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useMyAgenda } from '@/hooks/useMyAgenda';
import {
  eventIdForSlug,
  useFeaturedEvents,
  useProfilePage,
  useSaveProfilePage,
  useUsernameAliases,
  type ProfilePage,
} from '@/hooks/useProfilePage';
import type { Track } from '@/components/transit/routeBulletMap';
import { cn } from '@/lib/utils';

const TRACKS: Track[] = ['pink', 'blue', 'green', 'yellow'];
const SWATCH: Record<Track, string> = {
  pink: 'bg-track-pink',
  blue: 'bg-track-blue',
  green: 'bg-track-green',
  yellow: 'bg-track-yellow',
};
const MAX_EVENTS = 5;

/** Public link page, profile colour, featured events and extra @handles. */
export function LinkPageSettings({ username }: { username: string | null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const page = useProfilePage(user?.id);
  const save = useSaveProfilePage();
  const { aliases, add, remove } = useUsernameAliases();
  const [aliasInput, setAliasInput] = useState('');
  const [from, to] = useMemo(() => {
    const now = new Date();
    return [now, new Date(now.getTime() + 365 * 86_400_000)];
  }, []);
  const agenda = useMyAgenda(from, to);
  const current: ProfilePage = {
    public_page: page.data?.public_page ?? false,
    theme: page.data?.theme ?? null,
    event_ids: page.data?.event_ids ?? [],
  };
  const featured = useFeaturedEvents(current.event_ids);
  const candidates = agenda.items.filter(
    (item) =>
      (item.kind === 'event_rsvp' || item.kind === 'event_saved') &&
      item.open_target.startsWith('/events/'),
  );
  const publicUrl = username ? `${window.location.origin}/u/${username}` : null;

  const update = (patch: Partial<ProfilePage>) =>
    save.mutate(
      { ...current, ...patch },
      {
        onError: () =>
          toast({
            title: t('profile.linkPage.saveFailed', 'Could not save'),
            variant: 'destructive',
          }),
      },
    );

  const addEvent = async (slug: string) => {
    const id = await eventIdForSlug(slug);
    if (id && !current.event_ids.includes(id))
      update({ event_ids: [...current.event_ids, id].slice(0, MAX_EVENTS) });
  };

  const addAlias = () =>
    add.mutate(aliasInput, {
      onSuccess: () => setAliasInput(''),
      onError: (error) =>
        toast({
          title:
            error.message === 'limit'
              ? t('profile.linkPage.aliasLimit', 'You can have 3 extra handles.')
              : t('profile.linkPage.aliasTaken', 'That handle is not available.'),
          variant: 'destructive',
        }),
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle id="settings-link-page" icon={Globe}>
          {t('profile.linkPage.title', 'Link page')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <section aria-labelledby="settings-link-page" className="flex flex-col gap-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="public-link-page">
                {t('profile.linkPage.public', 'Public link page')}
              </Label>
              <p className="text-13 text-muted-foreground">
                {t(
                  'profile.linkPage.publicHelp',
                  'Lets anyone with your link or QR code see your avatar, bio, links set to Public and featured events, without signing in. Nothing else on your profile.',
                )}
              </p>
              {current.public_page && publicUrl && (
                <a href={publicUrl} className="text-13 break-all">
                  {publicUrl}
                </a>
              )}
              {!username && (
                <p className="text-13 text-muted-foreground">
                  {t('profile.linkPage.needsUsername', 'Choose a username first.')}
                </p>
              )}
            </div>
            <Switch
              id="public-link-page"
              checked={!!current.public_page}
              disabled={!username || page.isLoading}
              onCheckedChange={(checked) => update({ public_page: checked })}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">
              {t('profile.linkPage.colour', 'Profile colour')}
            </legend>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={current.theme === null ? 'default' : 'outline'}
                aria-pressed={current.theme === null}
                onClick={() => update({ theme: null })}
              >
                {t('profile.linkPage.colourAuto', 'Automatic')}
              </Button>
              {TRACKS.map((track) => (
                <button
                  key={track}
                  type="button"
                  aria-pressed={current.theme === track}
                  aria-label={t(`profile.linkPage.colours.${track}`, track)}
                  onClick={() => update({ theme: track })}
                  className={cn(
                    'size-9 rounded-full border border-track-ring',
                    SWATCH[track],
                    current.theme === track && 'ring-2 ring-foreground ring-offset-2',
                  )}
                />
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              {t('profile.linkPage.events', 'Featured events')}
            </h3>
            <p className="text-13 text-muted-foreground">
              {t(
                'profile.linkPage.eventsHelp',
                'Up to 5 events you are going to or saved. Shown on your profile.',
              )}
            </p>
            {(featured.data ?? []).map((event) => (
              <div key={event.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-sm">{event.title}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('profile.linkPage.removeEvent', 'Remove event')}
                  onClick={() =>
                    update({ event_ids: current.event_ids.filter((id) => id !== event.id) })
                  }
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            ))}
            {current.event_ids.length < MAX_EVENTS && candidates.length > 0 && (
              <select
                aria-label={t('profile.linkPage.addEvent', 'Add an event')}
                className="h-10 rounded-element border border-input bg-background px-2 text-sm"
                value=""
                onChange={(e) => e.target.value && void addEvent(e.target.value)}
              >
                <option value="">{t('profile.linkPage.addEvent', 'Add an event')}</option>
                {candidates.map((item) => (
                  <option key={item.id} value={item.open_target.slice('/events/'.length)}>
                    {item.title}
                  </option>
                ))}
              </select>
            )}
            {candidates.length === 0 && current.event_ids.length === 0 && (
              <p className="text-13 text-muted-foreground">
                {t('profile.linkPage.noEvents', 'No upcoming events yet. RSVP or save one first.')}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              {t('profile.linkPage.aliases', 'Extra handles')}
            </h3>
            <p className="text-13 text-muted-foreground">
              {t(
                'profile.linkPage.aliasesHelp',
                'Up to 3 more @handles that open your profile, for example the name you use elsewhere.',
              )}
            </p>
            {aliases.map((alias) => (
              <div key={alias} className="flex items-center justify-between gap-2">
                <span className="text-sm">@{alias}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('profile.linkPage.removeAlias', 'Remove handle')}
                  onClick={() => remove.mutate(alias)}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            ))}
            {aliases.length < 3 && (
              <div className="flex gap-2">
                <Input
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && aliasInput.trim() && addAlias()}
                  placeholder={t('profile.linkPage.aliasPlaceholder', '@handle')}
                  aria-label={t('profile.linkPage.aliasInput', 'New handle')}
                />
                <Button
                  type="button"
                  disabled={!aliasInput.trim() || add.isPending}
                  onClick={addAlias}
                >
                  {t('profile.linkPage.addAlias', 'Add')}
                </Button>
              </div>
            )}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
