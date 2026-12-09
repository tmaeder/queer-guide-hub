import {
  Bell,
  Download,
  Fingerprint,
  Heart,
  KeyRound,
  Palette,
  Plane,
  Shield,
  ShieldCheck,
  User,
  UserRound,
  Users,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import {
  SETTINGS_SECTIONS,
  type ProfileEditorSection,
  type SettingsSection,
} from '@/lib/profileEditing';

/** Settings groups: who you are, how the site works for you, your account. */
export const SETTINGS_GROUPS: { label: string; sections: SettingsSection[] }[] = [
  { label: 'You', sections: ['profile', 'body', 'identity', 'dating'] },
  { label: 'Preferences', sections: ['travel', 'notifications', 'display'] },
  {
    label: 'Account',
    sections: ['privacy', 'security', 'verification', 'data', 'membership'].filter((s) =>
      SETTINGS_SECTIONS.includes(s as SettingsSection),
    ) as SettingsSection[],
  },
];

export const SETTINGS_NAV: Record<SettingsSection, { label: string; icon: typeof User }> = {
  profile: { label: 'Profile', icon: User },
  identity: { label: 'Identity', icon: Fingerprint },
  dating: { label: 'Dating & 18+', icon: Heart },
  body: { label: 'Body & about', icon: UserRound },
  privacy: { label: 'Privacy & visibility', icon: Shield },
  security: { label: 'Sign-in & security', icon: KeyRound },
  notifications: { label: 'Notifications', icon: Bell },
  travel: { label: 'Travel', icon: Plane },
  display: { label: 'Language & display', icon: Palette },
  verification: { label: 'Verification', icon: ShieldCheck },
  data: { label: 'Your data', icon: Download },
  membership: { label: 'Association', icon: Users },
};

/** Translated section titles (literal keys, so the dead-key check can see them). */
export function useSettingsSectionTitles(): Record<ProfileEditorSection, string> {
  const { t } = useTranslation();
  return {
    profile: t('settings.sections.profile.title', 'Profile'),
    identity: t('settings.sections.identity.title', 'Identity'),
    dating: t('settings.sections.dating.title', 'Dating & 18+'),
    body: t('settings.sections.body.title', 'Body & about'),
    privacy: t('settings.sections.privacy.title', 'Privacy & visibility'),
    security: t('settings.sections.security.title', 'Sign-in & security'),
    notifications: t('settings.sections.notifications.title', 'Notifications'),
    travel: t('settings.sections.travel.title', 'Travel'),
    display: t('settings.sections.display.title', 'Language & display'),
    verification: t('settings.sections.verification.title', 'Verification'),
    data: t('settings.sections.data.title', 'Your data'),
    membership: t('settings.sections.membership.title', 'Association'),
    avatar: t('settings.sections.avatar.title', 'Your avatar'),
  };
}

/** Translated group labels, keyed by SETTINGS_GROUPS[].label. */
export function useSettingsGroupLabels(): Record<string, string> {
  const { t } = useTranslation();
  return {
    You: t('settings.groups.you', 'You'),
    Preferences: t('settings.groups.preferences', 'Preferences'),
    Account: t('settings.groups.account', 'Account'),
  };
}
