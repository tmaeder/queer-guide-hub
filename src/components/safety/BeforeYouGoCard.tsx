import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BellOff, LogOut, ShieldCheck, Smartphone } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { useToast } from '@/hooks/use-toast';
import { useSignedInSessions } from '@/hooks/useAccountSecurity';
import { useMessageDevices } from '@/hooks/useMessageDevices';

type Key = 'discreet_notifications' | 'quick_exit';

function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

/**
 * Trip safety briefing, high/critical-risk trips: three things to set before
 * travelling to a country where being queer can be prosecuted. Each row shows
 * whether it is done and does it in one tap; nothing is turned on by itself.
 *
 * Replaces the single discreet-notifications prompt this card grew out of.
 */
export function BeforeYouGoCard() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { profile, updateProfile } = useProfile();
  const sessions = useSignedInSessions().list;
  const devices = useMessageDevices().list;
  const [saving, setSaving] = useState<Key | null>(null);

  if (!user || !profile) return null;

  const privacy = asObject(profile.privacy_settings);
  const discreet = privacy.discreet_notifications === true;
  const quickExit = privacy.quick_exit === true;
  const otherSignIns =
    (sessions.data ?? []).filter((s) => !s.is_current).length +
    (devices.data ?? []).filter((d) => !d.thisDevice).length;

  const turnOn = async (key: Key) => {
    setSaving(key);
    const r = await updateProfile({
      privacy_settings: { ...privacy, [key]: true },
    } as Parameters<typeof updateProfile>[0]);
    setSaving(null);
    if (r.error) toast({ title: t('common.error', 'Error'), variant: 'destructive' });
  };

  const done = t('safety.beforeYouGo.done', { defaultValue: 'Done' });

  const rows = [
    {
      key: 'discreet',
      icon: BellOff,
      label: t('safety.beforeYouGo.discreet', {
        defaultValue: 'Lock-screen notifications and emails name no one and quote nothing',
      }),
      isDone: discreet,
      action: (
        <Button
          size="sm"
          variant="outline"
          loading={saving === 'discreet_notifications'}
          onClick={() => void turnOn('discreet_notifications')}
        >
          {t('safety.beforeYouGo.turnOn', { defaultValue: 'Turn on' })}
        </Button>
      ),
    },
    {
      key: 'quickExit',
      icon: LogOut,
      label: t('safety.beforeYouGo.quickExit', {
        defaultValue: 'A quick exit button on every page',
      }),
      isDone: quickExit,
      action: (
        <Button
          size="sm"
          variant="outline"
          loading={saving === 'quick_exit'}
          onClick={() => void turnOn('quick_exit')}
        >
          {t('safety.beforeYouGo.turnOn', { defaultValue: 'Turn on' })}
        </Button>
      ),
    },
    {
      key: 'signIns',
      icon: Smartphone,
      label:
        otherSignIns > 0
          ? t('safety.beforeYouGo.signInsSome', {
              defaultValue:
                '{{count}} other sign-in(s) or browser(s) can reach your account. Leave only the devices you are taking.',
              count: otherSignIns,
            })
          : t('safety.beforeYouGo.signInsNone', {
              defaultValue: 'Signed in only on this device',
            }),
      isDone: otherSignIns === 0,
      action: (
        <Button size="sm" variant="outline" asChild>
          <LocalizedLink to="/settings/security">
            {t('safety.beforeYouGo.review', { defaultValue: 'Review' })}
          </LocalizedLink>
        </Button>
      ),
    },
  ];

  return (
    <section
      aria-labelledby="before-you-go-title"
      className="flex flex-col gap-2 rounded-element bg-muted p-4"
    >
      <h3 id="before-you-go-title" className="flex items-center gap-2 text-sm font-bold">
        <ShieldCheck size={16} aria-hidden />
        {t('safety.beforeYouGo.title', { defaultValue: 'Before you go' })}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t('safety.beforeYouGo.body', {
          defaultValue:
            'This trip includes a country where being queer can be prosecuted. These keep what is on your phone and in your inbox from giving you away.',
        })}
      </p>
      <ul className="flex flex-col divide-y divide-border">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2.5 py-2">
            <r.icon size={16} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 text-sm">{r.label}</span>
            {r.isDone ? <Badge variant="secondary">{done}</Badge> : r.action}
          </li>
        ))}
      </ul>
    </section>
  );
}
