import { useTranslation } from 'react-i18next';
import { useMyIntimateProfile } from '@/hooks/useIntimateProfile';
import { useDatingMatchingSettings } from '@/hooks/useDatingMatching';

/**
 * Top of Settings → Dating & 18+: whether you can be found, before any control.
 * The discovery switch opens the matching card and the intimate profile's
 * show/hide sits at the end of the page, so neither answers "who can see me
 * here" at a glance. Says nothing until both have loaded.
 */
export function DatingStatus() {
  const { t } = useTranslation();
  const dating = useDatingMatchingSettings();
  const intimate = useMyIntimateProfile();
  // A failed load must not read as "off" or "not set up".
  if (!dating.isSuccess || !intimate.isSuccess) return null;

  const discovery = dating.data?.dating_enabled
    ? t('settings.datingStatus.discoveryOn', {
        defaultValue: 'Dating discovery: on, shown to members who also opted in.',
      })
    : t('settings.datingStatus.discoveryOff', { defaultValue: 'Dating discovery: off.' });
  const profile = !intimate.data
    ? t('settings.datingStatus.intimateNone', { defaultValue: 'Intimate profile: not set up.' })
    : intimate.data.opted_in_at
      ? t('settings.datingStatus.intimateOn', {
          defaultValue: 'Intimate profile: visible to opted-in 18+ members.',
        })
      : t('settings.datingStatus.intimateOff', { defaultValue: 'Intimate profile: hidden.' });

  return (
    <p role="status" className="rounded-element bg-muted px-4 py-2 text-sm">
      {discovery} {profile}
    </p>
  );
}
