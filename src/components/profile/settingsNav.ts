import {
  Bell,
  Fingerprint,
  Heart,
  KeyRound,
  Palette,
  Plane,
  Shield,
  Siren,
  User,
  UserCog,
  UserRound,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import type { ProfileEditorSection, SettingsSection } from '@/lib/profileEditing';

/** Settings groups: who you are, how the site works for you, your account. */
export const SETTINGS_GROUPS: { label: string; sections: SettingsSection[] }[] = [
  { label: 'You', sections: ['profile', 'body', 'identity', 'dating'] },
  { label: 'Preferences', sections: ['travel', 'notifications', 'display'] },
  { label: 'Account', sections: ['privacy', 'security', 'sos', 'data'] },
];

export const SETTINGS_NAV: Record<SettingsSection, { label: string; icon: typeof User }> = {
  profile: { label: 'Profile', icon: User },
  identity: { label: 'Identity', icon: Fingerprint },
  dating: { label: 'Dating & 18+', icon: Heart },
  body: { label: 'Body & about', icon: UserRound },
  privacy: { label: 'Privacy & visibility', icon: Shield },
  security: { label: 'Sign-in & security', icon: KeyRound },
  sos: { label: 'SOS contacts', icon: Siren },
  notifications: { label: 'Notifications', icon: Bell },
  travel: { label: 'Travel', icon: Plane },
  display: { label: 'Language & display', icon: Palette },
  data: { label: 'Your account', icon: UserCog },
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
    sos: t('sos.contacts.title', 'SOS contacts'),
    notifications: t('settings.sections.notifications.title', 'Notifications'),
    travel: t('settings.sections.travel.title', 'Travel'),
    display: t('settings.sections.display.title', 'Language & display'),
    data: t('settings.sections.data.title', 'Your account'),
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
