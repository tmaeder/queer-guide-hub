import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { BellOff } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { useToast } from '@/hooks/use-toast';

function discreetOn(privacy: unknown): boolean {
  return (
    !!privacy &&
    typeof privacy === 'object' &&
    (privacy as Record<string, unknown>).discreet_notifications === true
  );
}

interface Props {
  /**
   * `toggle`: a one-tap button that saves the setting here.
   * `link`: send the member to Settings → Security instead. Use it inside the
   * settings editor, which saves `privacy_settings` from its own copy and
   * would overwrite a change written beside it.
   */
  mode: 'toggle' | 'link';
  /** Why the prompt appears here, in one sentence. */
  reason: string;
}

/**
 * Discreet notifications, offered where the risk is: a trip to a country that
 * criminalises queer people, or turning on push. Shows nothing once the
 * setting is on, or for signed-out visitors.
 *
 * The setting stays opt-in (2026-12-08 plan: protective changes to what a
 * member sees are one switch, default off); this only puts the switch where a
 * member who needs it is, instead of under Settings → Privacy alone.
 */
export function DiscreetModePrompt({ mode, reason }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { profile, updateProfile } = useProfile();
  const [saving, setSaving] = useState(false);

  if (!user || !profile || discreetOn(profile.privacy_settings)) return null;

  const turnOn = async () => {
    setSaving(true);
    const current =
      profile.privacy_settings && typeof profile.privacy_settings === 'object'
        ? (profile.privacy_settings as Record<string, unknown>)
        : {};
    const r = await updateProfile({
      privacy_settings: { ...current, discreet_notifications: true },
    } as Parameters<typeof updateProfile>[0]);
    setSaving(false);
    toast(
      r.error
        ? { title: t('common.error', 'Error'), variant: 'destructive' }
        : {
            title: t('safety.discreetPrompt.done', {
              defaultValue: 'Discreet notifications are on.',
            }),
          },
    );
  };

  return (
    <div
      role="note"
      className="flex flex-col gap-2 rounded-element bg-muted p-4 sm:flex-row sm:items-center"
    >
      <BellOff size={18} aria-hidden className="shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {t('safety.discreetPrompt.title', {
            defaultValue: 'Hide names and messages on your lock screen?',
          })}
        </p>
        <p className="text-xs text-muted-foreground">{reason}</p>
      </div>
      {mode === 'toggle' ? (
        <Button size="sm" variant="outline" loading={saving} onClick={() => void turnOn()}>
          {t('safety.discreetPrompt.turnOn', { defaultValue: 'Turn on discreet notifications' })}
        </Button>
      ) : (
        <Button size="sm" variant="outline" asChild>
          <LocalizedLink to="/settings/security">
            {t('safety.discreetPrompt.open', { defaultValue: 'Open security settings' })}
          </LocalizedLink>
        </Button>
      )}
    </div>
  );
}
