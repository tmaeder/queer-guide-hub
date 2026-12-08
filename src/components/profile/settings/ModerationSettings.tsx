import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ShieldAlert, X } from '@/components/icons';
import { useMutedProfiles, useSocialModeration } from '@/hooks/useSocialModeration';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { SELF_LABELS, type LabelPreference, type SelfLabel } from '@/lib/atprotoModeration';

// Bluesky defaults (DEFAULT_LABEL_SETTINGS), shown before the viewer picks.
const DEFAULT_PREF: Record<SelfLabel, LabelPreference> = {
  porn: 'hide',
  sexual: 'warn',
  nudity: 'ignore',
  'graphic-media': 'warn',
};
const PREFS: LabelPreference[] = ['hide', 'warn', 'ignore'];

/** Mutes, muted words and content-label preferences — Bluesky's moderation model. */
export function ModerationSettings() {
  const { t } = useTranslation();
  const prefText: Record<LabelPreference, string> = {
    hide: t('settings.moderation.pref.hide', 'Hide'),
    warn: t('settings.moderation.pref.warn', 'Warn'),
    ignore: t('settings.moderation.pref.show', 'Show'),
  };
  const labelText: Record<SelfLabel, string> = {
    porn: t('settings.moderation.labels.porn', 'Adult content'),
    sexual: t('settings.moderation.labels.sexual', 'Sexually suggestive'),
    nudity: t('settings.moderation.labels.nudity', 'Non-sexual nudity'),
    'graphic-media': t('settings.moderation.labels.graphicMedia', 'Graphic media'),
  };
  const m = useSocialModeration();
  const age = useAgeAffirmation();
  // One switch for adult content: the site-wide 18+ affirmation (venues,
  // listings, pages) and adult-labelled posts used to be two separate switches.
  const adultOn = age.affirmed && m.adultContentEnabled;
  const setAdult = (on: boolean) => {
    if (on) void age.affirm();
    else age.revoke();
    m.savePrefs.mutate({ adultContentEnabled: on, labelPrefs: m.labelPrefs });
  };
  const { data: mutedProfiles = [] } = useMutedProfiles(m.mutedUserIds);
  const [word, setWord] = useState('');

  const setPref = (label: SelfLabel, pref: LabelPreference) =>
    m.savePrefs.mutate({
      adultContentEnabled: m.adultContentEnabled,
      labelPrefs: { ...m.labelPrefs, [label]: pref },
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle icon={ShieldAlert}>{t('settings.moderation.title', 'Moderation')}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            'settings.moderation.description',
            'Muted accounts and words are private. Labels follow the same rules as Bluesky.',
          )}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="adult-content">
              {t('settings.moderation.adult.label', 'Show adult content')}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.moderation.adult.hint',
                'I am 18 or older. Shows 18+ venues, listings and pages, and posts labelled adult or sexual. Off hides them everywhere.',
              )}
            </p>
          </div>
          <Switch
            id="adult-content"
            checked={adultOn}
            disabled={age.checking}
            onCheckedChange={setAdult}
          />
        </div>

        <fieldset className="flex flex-col gap-4">
          <legend className="text-sm font-medium">
            {t('settings.moderation.contentLabels', 'Content labels')}
          </legend>
          {SELF_LABELS.map((l) => (
            <div key={l} className="flex items-center justify-between gap-4">
              <Label htmlFor={`label-pref-${l}`}>{labelText[l]}</Label>
              <Select
                value={m.labelPrefs[l] ?? DEFAULT_PREF[l]}
                onValueChange={(v) => setPref(l, v as LabelPreference)}
              >
                <SelectTrigger id={`label-pref-${l}`} className="w-32 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PREFS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {prefText[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </fieldset>

        <div className="flex flex-col gap-2">
          <Label htmlFor="muted-word">
            {t('settings.moderation.mutedWords.label', 'Muted words and tags')}
          </Label>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!word.trim()) return;
              m.addMutedWord.mutate({ value: word }, { onSuccess: () => setWord('') });
            }}
          >
            <Input
              id="muted-word"
              value={word}
              maxLength={100}
              onChange={(e) => setWord(e.target.value)}
              placeholder={t('settings.moderation.mutedWords.placeholder', 'Word or #tag')}
            />
            <Button type="submit" disabled={!word.trim() || m.addMutedWord.isPending}>
              {t('settings.moderation.mute', 'Mute')}
            </Button>
          </form>
          {m.mutedWords.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('settings.moderation.mutedWords.empty', 'No muted words yet.')}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {m.mutedWords.map((w) => (
                <li key={w.id}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => m.removeMutedWord.mutate(w.id)}
                    aria-label={t('settings.moderation.unmuteWord', 'Unmute {{word}}', {
                      word: w.value,
                    })}
                  >
                    {w.value}
                    <X size={12} className="ml-1" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-medium">
            {t('settings.moderation.mutedAccounts.title', 'Muted accounts')}
          </h4>
          {m.mutedUserIds.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('settings.moderation.mutedAccounts.empty', 'No muted accounts yet.')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {m.mutedUserIds.map((id) => {
                const p = mutedProfiles.find((x) => x.user_id === id);
                const name =
                  p?.display_name ||
                  (p?.username ? `@${p.username}` : t('settings.moderation.member', 'Member'));
                return (
                  <li key={id} className="flex items-center justify-between gap-4">
                    <span className="text-sm">{name}</span>
                    <Button size="sm" variant="outline" onClick={() => m.unmute.mutate(id)}>
                      {t('settings.moderation.unmute', 'Unmute')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
