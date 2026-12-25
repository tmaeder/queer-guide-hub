import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SwitchField } from './fields';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { ProfileFormData } from '@/types/profileForm';
import { readReceiptsEnabled } from '@/lib/messaging/readReceipts';
import {
  FRIENDS_DISPLAYS,
  GROUPS_DISPLAYS,
  friendsDisplay,
  groupsDisplay,
} from '@/lib/profileSocialDisplay';
import {
  BellOff,
  Cake,
  CheckCheck,
  Eye,
  Fingerprint,
  Flag,
  History,
  Link,
  PenLine,
  Rss,
  User,
  Users,
  UsersRound,
  type LucideIcon,
} from '@/components/icons';

type Level = 'public' | 'community' | 'friends' | 'private';

// Low to high exposure.
const RANK: Record<Level, number> = { private: 0, friends: 1, community: 2, public: 3 };

const LEVELS: Level[] = ['public', 'community', 'friends', 'private'];

const CUSTOM = 'custom';

/** Stored tier, with legacy booleans read the way the server reads them. */
function asLevel(v: unknown, fallback: Level): Level {
  if (v === true || v === 'true') return 'public';
  if (v === false || v === 'false') return 'private';
  return typeof v === 'string' && Object.hasOwn(RANK, v) ? (v as Level) : fallback;
}

const minLevel = (a: Level, b: Level): Level => (RANK[a] <= RANK[b] ? a : b);

/** Fine-tune rows. Picking a level writes it to every key; defaults match the server's. */
const GROUPS: {
  id: string;
  icon: LucideIcon;
  keys: { key: string; fallback: Level }[];
}[] = [
  {
    id: 'about_visibility',
    icon: User,
    keys: [
      { key: 'pronouns_visibility', fallback: 'public' },
      { key: 'flags_visibility', fallback: 'public' },
      { key: 'location_visibility', fallback: 'public' },
      { key: 'interests_visibility', fallback: 'community' },
    ],
  },
  {
    id: 'identity_relationships_visibility',
    icon: Fingerprint,
    keys: [
      { key: 'identity_visibility', fallback: 'friends' },
      { key: 'relationships_visibility', fallback: 'friends' },
    ],
  },
  {
    id: 'activity_group_visibility',
    icon: PenLine,
    keys: [
      { key: 'contributions_visibility', fallback: 'public' },
      { key: 'travel_visibility', fallback: 'public' },
      { key: 'social_visibility', fallback: 'community' },
    ],
  },
  {
    id: 'contact_visibility',
    icon: Link,
    keys: [{ key: 'contact_visibility', fallback: 'friends' }],
  },
];

interface PrivacyTabProps {
  formData: ProfileFormData;
  onPrivacyChange: (field: string, value: string | boolean) => void;
  focusField?: string;
}

function LevelSelect({
  id,
  icon: Icon,
  label,
  description,
  value,
  max,
  onChange,
  describedBy,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  description?: string;
  value: string;
  /** Highest level offered; levels above it are left out. */
  max: Level;
  onChange: (v: Level) => void;
  /** Ids of lines that describe this control. */
  describedBy?: string;
}) {
  const { t } = useTranslation();
  const levelLabel: Record<Level, string> = {
    public: t('settings.privacy.levels.public', { defaultValue: 'Everyone' }),
    community: t('settings.privacy.levels.community', { defaultValue: 'Members' }),
    friends: t('settings.privacy.levels.friends', { defaultValue: 'Friends' }),
    private: t('settings.privacy.levels.private', { defaultValue: 'Only me' }),
  };
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 gap-2.5">
        <Icon size={18} aria-hidden className="mt-px shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <Label htmlFor={id}>
            <span className="text-sm font-medium">{label}</span>
          </Label>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      </div>
      <Select value={value} onValueChange={(v) => onChange(v as Level)}>
        <SelectTrigger
          id={id}
          aria-describedby={describedBy}
          className="w-full sm:w-40 sm:shrink-0"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {value === CUSTOM && (
            <SelectItem value={CUSTOM} disabled>
              {t('settings.privacy.levels.custom', { defaultValue: 'Custom' })}
            </SelectItem>
          )}
          {LEVELS.filter((l) => RANK[l] <= RANK[max]).map((l) => (
            <SelectItem key={l} value={l}>
              {levelLabel[l]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** One "what to show" choice: a label and a small fixed list of options. */
function ChoiceSelect<T extends string>({
  id,
  icon: Icon,
  label,
  description,
  value,
  options,
  onChange,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  description?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 gap-2.5">
        <Icon size={18} aria-hidden className="mt-px shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <Label htmlFor={id}>
            <span className="text-sm font-medium">{label}</span>
          </Label>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      </div>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} className="w-full sm:w-40 sm:shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PrivacyTab({ formData, onPrivacyChange, focusField }: PrivacyTabProps) {
  const { t } = useTranslation();
  const groupText: Record<string, { label: string; description: string }> = {
    about_visibility: {
      label: t('settings.privacy.groups.about.label', { defaultValue: 'About you' }),
      description: t('settings.privacy.groups.about.description', {
        defaultValue: 'Pronouns, pride flags, location, interests and work',
      }),
    },
    identity_relationships_visibility: {
      label: t('settings.privacy.groups.identity.label', {
        defaultValue: 'Identity & relationships',
      }),
      description: t('settings.privacy.groups.identity.description', {
        defaultValue: 'Gender, orientation, chosen family, relationship details',
      }),
    },
    activity_group_visibility: {
      label: t('settings.privacy.groups.activity.label', { defaultValue: 'Activity' }),
      description: t('settings.privacy.groups.activity.description', {
        defaultValue: 'Posts, reviews and photos; the Travel tab; friends and groups counts',
      }),
    },
    contact_visibility: {
      label: t('settings.privacy.groups.contact.label', { defaultValue: 'Contact' }),
      description: t('settings.privacy.groups.contact.description', {
        defaultValue: 'Website and social links',
      }),
    },
  };
  const displayLabel: Record<'list' | 'count' | 'hidden', string> = {
    list: t('settings.privacy.display.list', { defaultValue: 'List' }),
    count: t('settings.privacy.display.count', { defaultValue: 'Number only' }),
    hidden: t('settings.privacy.display.hidden', { defaultValue: 'Hide' }),
  };
  const ps = formData.privacy_settings as unknown as Record<string, unknown>;
  useEffect(() => {
    if (!focusField) return;
    // Old links name a single key; it now lives in a row.
    const id = GROUPS.find((g) => g.keys.some((k) => k.key === focusField))?.id ?? focusField;
    const control = document.getElementById(id);
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'nearest' });
  }, [focusField]);

  const main = asLevel(ps.profile_visibility, 'public');
  const onlyMe = main === 'private';

  /** What a row shows: the level every key really gets (capped by main), or Custom. */
  const groupValue = (keys: { key: string; fallback: Level }[]): string => {
    const effective = keys.map((k) => minLevel(asLevel(ps[k.key], k.fallback), main));
    return effective.every((v) => v === effective[0]) ? effective[0] : CUSTOM;
  };

  // A row key stored above the main level is kept; the server caps it until the main level widens.
  const keptAbove = GROUPS.some((g) =>
    g.keys.some((k) => RANK[asLevel(ps[k.key], k.fallback)] > RANK[main]),
  );

  // The activity feed's server rule does not check the main level, so show the stored value.
  const activityLevel = asLevel(ps.activity_visibility, 'private');
  const activityOn = activityLevel !== 'private';
  const activityNote = !onlyMe
    ? undefined
    : activityOn
      ? activityLevel === 'friends'
        ? t('settings.privacy.activity.stillFriends', {
            defaultValue: 'Your recent activity is still visible to friends.',
          })
        : t('settings.privacy.activity.stillMembers', {
            defaultValue: 'Your recent activity is still visible to members.',
          })
      : t('settings.privacy.activity.unavailable', {
          defaultValue: 'Not available while your profile is Only me.',
        });
  const decorateOn = ps.decorate_avatar === true;
  const openWebOn = ps.open_web === true;
  // Profiles visible to members are already in the similar-members list.
  const similarImplied = main === 'public' || main === 'community';
  const similarOn = similarImplied || ps.show_in_similar === true;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle icon={Eye}>
            {t('settings.privacy.title', { defaultValue: 'Who can see your profile' })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <LevelSelect
                id="profile_visibility"
                icon={User}
                label={t('settings.privacy.yourProfile', { defaultValue: 'Your profile' })}
                value={main}
                max="public"
                onChange={(v) => onPrivacyChange('profile_visibility', v)}
                describedBy={
                  [onlyMe && 'profile_visibility-only-me', keptAbove && 'profile_visibility-kept']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              />
              {onlyMe && (
                <p id="profile_visibility-only-me" className="text-xs text-muted-foreground">
                  {t('settings.privacy.onlyMeNote', {
                    defaultValue: 'Members still see your username, avatar and join date.',
                  })}
                </p>
              )}
              {keptAbove && (
                <p id="profile_visibility-kept" className="text-xs text-muted-foreground">
                  {t('settings.privacy.keptNote', {
                    defaultValue:
                      'Fine-tune choices above this level are kept and apply again if you widen it.',
                  })}
                </p>
              )}
            </div>

            {!onlyMe && (
              <section aria-labelledby="privacy-fine-tune" className="flex flex-col gap-4">
                <h4 id="privacy-fine-tune" className="text-sm font-medium">
                  {t('settings.privacy.fineTune', { defaultValue: 'Fine-tune' })}
                </h4>
                {GROUPS.map((g) => (
                  <LevelSelect
                    key={g.id}
                    id={g.id}
                    icon={g.icon}
                    label={groupText[g.id].label}
                    description={groupText[g.id].description}
                    value={groupValue(g.keys)}
                    max={main}
                    onChange={(v) => g.keys.forEach((k) => onPrivacyChange(k.key, v))}
                  />
                ))}
                <ChoiceSelect
                  id="friends_display"
                  icon={UsersRound}
                  label={t('settings.privacy.friendsDisplay.label', {
                    defaultValue: 'Show friends as',
                  })}
                  description={t('settings.privacy.friendsDisplay.description', {
                    defaultValue:
                      'Shown to whoever can see your Activity. A friend is only listed to people they let see their own friends.',
                  })}
                  value={friendsDisplay(ps)}
                  options={FRIENDS_DISPLAYS.map((v) => ({ value: v, label: displayLabel[v] }))}
                  onChange={(v) => onPrivacyChange('friends_display', v)}
                />
                <ChoiceSelect
                  id="groups_display"
                  icon={Users}
                  label={t('settings.privacy.groupsDisplay.label', {
                    defaultValue: 'Show groups as',
                  })}
                  description={t('settings.privacy.groupsDisplay.description', {
                    defaultValue:
                      'Shown to whoever can see your Activity. Private groups are only listed to their members.',
                  })}
                  value={groupsDisplay(ps)}
                  options={GROUPS_DISPLAYS.map((v) => ({ value: v, label: displayLabel[v] }))}
                  onChange={(v) => onPrivacyChange('groups_display', v)}
                />
              </section>
            )}

            <p className="text-xs text-muted-foreground">
              {t('settings.privacy.contactNever', {
                defaultValue: 'Your email and phone number are never shown on your public profile.',
              })}
            </p>
            {/* A switch that cannot apply is disabled only while off, so a stale "on" can still be turned off. */}
            <SwitchField
              id="activity_visibility"
              icon={History}
              label={t('settings.privacy.activity.label', {
                defaultValue: 'Show my recent activity',
              })}
              description={t('settings.privacy.activity.description', {
                defaultValue:
                  'Check-ins, event RSVPs, groups you join, trips you start and similar updates, as a feed on your profile. Off by default.',
              })}
              checked={activityOn}
              disabled={onlyMe && !activityOn}
              note={activityNote}
              onChange={(v) => onPrivacyChange('activity_visibility', v ? 'friends' : 'private')}
            />
            <SwitchField
              id="decorate_avatar"
              icon={Flag}
              label={t('settings.privacy.decorate.label', { defaultValue: 'Decorate my avatar' })}
              description={t('settings.privacy.decorate.description', {
                defaultValue:
                  'Your flags as a ring around your avatar, wherever it shows, to whoever can see your flags. If you wear a hanky code, a pocket on your avatar too. Only other opted-in 18+ members see that.',
              })}
              checked={decorateOn}
              disabled={onlyMe && !decorateOn}
              note={
                onlyMe && !decorateOn
                  ? t('settings.privacy.decorate.onlyYou', {
                      defaultValue: 'Only you would see it.',
                    })
                  : undefined
              }
              onChange={(v) => onPrivacyChange('decorate_avatar', v)}
            />
            <SwitchField
              id="open_web"
              icon={Rss}
              label={t('settings.privacy.openWeb.label', { defaultValue: 'Open web' })}
              description={t('settings.privacy.openWeb.description', {
                defaultValue:
                  'Publish your public posts as an Atom feed and let fediverse apps find you as @handle@queer.guide. Posts with content warnings are never included.',
              })}
              checked={openWebOn}
              disabled={main !== 'public' && !openWebOn}
              note={
                main !== 'public' && !openWebOn
                  ? t('settings.privacy.openWeb.needsEveryone', {
                      defaultValue: 'Needs your profile set to Everyone.',
                    })
                  : undefined
              }
              onChange={(v) => onPrivacyChange('open_web', v)}
            />
            <SwitchField
              id="show_in_similar"
              icon={Users}
              label={t('settings.privacy.similar.label', {
                defaultValue: 'Show me to members with things in common',
              })}
              description={t('settings.privacy.similar.description', {
                defaultValue:
                  'Signed-in members who share interests, languages, hobbies, a home city, groups or events with you see your name, avatar and what you share. Places, events and trips only ever show as a number. Off by default.',
              })}
              checked={similarOn}
              disabled={similarImplied}
              note={
                similarImplied
                  ? t('settings.privacy.similar.implied', {
                      defaultValue: 'On while members can see your profile.',
                    })
                  : undefined
              }
              onChange={(v) => onPrivacyChange('show_in_similar', v)}
            />
            <SwitchField
              id="birthday_visibility"
              icon={Cake}
              label={t('settings.privacy.birthday.label', {
                defaultValue: 'Share birthday with friends',
              })}
              description={t('settings.privacy.birthday.description', {
                defaultValue:
                  'Friends see the month and day on their hub calendar. Your birth year and age are never shown.',
              })}
              checked={ps.birthday_visibility === 'friends'}
              onChange={(v) => onPrivacyChange('birthday_visibility', v ? 'friends' : 'private')}
            />
            <SwitchField
              id="read_receipts"
              icon={CheckCheck}
              label={t('settings.privacy.readReceipts.label', {
                defaultValue: 'Read receipts',
              })}
              description={t('settings.privacy.readReceipts.description', {
                defaultValue:
                  'In direct messages, people see when you have read their messages. If you turn this off, you also won’t see when they have read yours.',
              })}
              checked={readReceiptsEnabled(ps)}
              onChange={(v) => onPrivacyChange('read_receipts', v)}
            />
            <p className="flex items-start gap-2.5 text-sm">
              <BellOff size={18} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
              <span>
                {ps.discreet_notifications === true
                  ? t('settings.privacy.discreetStatus.on', {
                      defaultValue: 'Discreet notifications are on.',
                    })
                  : t('settings.privacy.discreetStatus.off', {
                      defaultValue: 'Discreet notifications are off.',
                    })}{' '}
                <LocalizedLink to="/settings/security" className="underline underline-offset-4">
                  {t('settings.privacy.discreetStatus.change', {
                    defaultValue: 'Change in Sign-in & security',
                  })}
                </LocalizedLink>
              </span>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
