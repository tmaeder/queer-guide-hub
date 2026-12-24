import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { useTranslation } from 'react-i18next';
import { VIBES, vibeIcon, vibeLabel } from '@/lib/searchVibes';
import type { Profile } from '@/hooks/useProfile';

function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  const list = (value as { list?: unknown } | null)?.list;
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Vibes (profiles.interests). Each tap saves. Spoken languages
 * (profiles.languages) moved to the Details card of the profile section.
 */
export function VibesEditor({
  profile,
  onUpdate,
  embedded = false,
}: {
  profile: Profile | null | undefined;
  onUpdate: (updates: Record<string, unknown>) => Promise<unknown>;
  /** Render as a section inside another card (the "What are you into?" card). */
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const vibeLabels: Record<string, string> = {
    cruisy: t('settings.vibes.options.cruisy', { defaultValue: 'cruisy' }),
    artsy: t('settings.vibes.options.artsy', { defaultValue: 'artsy' }),
    mixed: t('settings.vibes.options.mixed', { defaultValue: 'mixed' }),
    leather: t('settings.vibes.options.leather', { defaultValue: 'leather' }),
    'family-friendly': t('settings.vibes.options.familyFriendly', {
      defaultValue: 'family friendly',
    }),
    sober: t('settings.vibes.options.sober', { defaultValue: 'sober' }),
    kink: t('settings.vibes.options.kink', { defaultValue: 'kink' }),
    drag: t('settings.vibes.options.drag', { defaultValue: 'drag' }),
    intellectual: t('settings.vibes.options.intellectual', { defaultValue: 'intellectual' }),
    'queer-femme': t('settings.vibes.options.queerFemme', { defaultValue: 'queer femme' }),
    'trans-friendly': t('settings.vibes.options.transFriendly', {
      defaultValue: 'trans friendly',
    }),
    alternative: t('settings.vibes.options.alternative', { defaultValue: 'alternative' }),
    cozy: t('settings.vibes.options.cozy', { defaultValue: 'cozy' }),
    'dance-floor': t('settings.vibes.options.danceFloor', { defaultValue: 'dance floor' }),
  };
  const p = (profile ?? {}) as Record<string, unknown>;
  // Local copies so a tap shows at once; the saved row catches up on refetch.
  const [vibes, setVibes] = useState<string[] | null>(null);
  const currentVibes = vibes ?? asList(p.interests);

  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const heading = t('settings.vibes.vibesHeading', { defaultValue: 'Vibes' });
  const description = t('settings.vibes.description', {
    defaultValue: 'Used to rank places and events for you. Saved as you tap.',
  });
  const chips = (
    <div role="group" aria-label={heading} className="flex flex-wrap gap-1.5">
      {VIBES.map((v) => (
        <ToggleChip
          key={v}
          pressed={currentVibes.includes(v)}
          icon={vibeIcon(v)}
          onPressedChange={() => {
            const next = toggle(currentVibes, v);
            setVibes(next);
            void onUpdate({ interests: next });
          }}
        >
          <span className="inline-block first-letter:uppercase">
            {vibeLabels[v] ?? vibeLabel(v)}
          </span>
        </ToggleChip>
      ))}
    </div>
  );

  if (embedded) {
    return (
      <section aria-label={heading} className="flex flex-col gap-2">
        <h4 className="text-xs font-bold text-muted-foreground">{heading}</h4>
        <p className="text-13 text-muted-foreground">{description}</p>
        {chips}
      </section>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{heading}</CardTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent>{chips}</CardContent>
    </Card>
  );
}
