import { useEffect } from 'react';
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
import { PasskeyButton } from '@/components/auth/PasskeyButton';
import type { ProfileFormData } from '@/types/profileForm';
import {
  BellOff,
  Cake,
  Mail,
  Eye,
  Fingerprint,
  Flag,
  History,
  KeyRound,
  Link,
  PenLine,
  Rss,
  Shield,
  User,
  type LucideIcon,
} from '@/components/icons';

type Level = 'public' | 'community' | 'friends' | 'private';

// Low to high exposure.
const RANK: Record<Level, number> = { private: 0, friends: 1, community: 2, public: 3 };

const LEVEL_OPTIONS: { value: Level; label: string }[] = [
  { value: 'public', label: 'Everyone' },
  { value: 'community', label: 'Members' },
  { value: 'friends', label: 'Friends' },
  { value: 'private', label: 'Only me' },
];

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
  label: string;
  description: string;
  keys: { key: string; fallback: Level }[];
}[] = [
  {
    id: 'about_visibility',
    icon: User,
    label: 'About you',
    description: 'Pronouns, pride flags, location, interests and work',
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
    label: 'Identity & relationships',
    description: 'Gender, orientation, chosen family, relationship details',
    keys: [
      { key: 'identity_visibility', fallback: 'friends' },
      { key: 'relationships_visibility', fallback: 'friends' },
    ],
  },
  {
    id: 'activity_group_visibility',
    icon: PenLine,
    label: 'Activity',
    description: 'Posts, reviews and photos; the Travel tab; friends and groups counts',
    keys: [
      { key: 'contributions_visibility', fallback: 'public' },
      { key: 'travel_visibility', fallback: 'public' },
      { key: 'social_visibility', fallback: 'community' },
    ],
  },
  {
    id: 'contact_visibility',
    icon: Link,
    label: 'Contact',
    description: 'Website and social links',
    keys: [{ key: 'contact_visibility', fallback: 'friends' }],
  },
];

interface PrivacyTabProps {
  formData: ProfileFormData;
  hasPasskey: boolean;
  onPrivacyChange: (field: string, value: string | boolean) => void;
  showVisibility?: boolean;
  showSecurity?: boolean;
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
              Custom
            </SelectItem>
          )}
          {LEVEL_OPTIONS.filter((o) => RANK[o.value] <= RANK[max]).map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function PrivacyTab({
  formData,
  hasPasskey,
  onPrivacyChange,
  showVisibility = true,
  showSecurity = true,
  focusField,
}: PrivacyTabProps) {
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
      ? `Your recent activity is still visible to ${activityLevel === 'friends' ? 'friends' : 'members'}.`
      : 'Not available while your profile is Only me.';
  const decorateOn = ps.decorate_avatar === true;
  const openWebOn = ps.open_web === true;

  return (
    <div className="flex flex-col gap-6">
      {showVisibility && (
        <Card>
          <CardHeader>
            <CardTitle icon={Eye}>Who can see your profile</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <LevelSelect
                  id="profile_visibility"
                  icon={User}
                  label="Your profile"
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
                    Members still see your username, avatar and join date.
                  </p>
                )}
                {keptAbove && (
                  <p id="profile_visibility-kept" className="text-xs text-muted-foreground">
                    Fine-tune choices above this level are kept and apply again if you widen it.
                  </p>
                )}
              </div>

              {!onlyMe && (
                <section aria-labelledby="privacy-fine-tune" className="flex flex-col gap-4">
                  <h4 id="privacy-fine-tune" className="text-sm font-medium">
                    Fine-tune
                  </h4>
                  {GROUPS.map((g) => (
                    <LevelSelect
                      key={g.id}
                      id={g.id}
                      icon={g.icon}
                      label={g.label}
                      description={g.description}
                      value={groupValue(g.keys)}
                      max={main}
                      onChange={(v) => g.keys.forEach((k) => onPrivacyChange(k.key, v))}
                    />
                  ))}
                </section>
              )}

              <p className="text-xs text-muted-foreground">
                Your email and phone number are never shown on your public profile.
              </p>
              {/* A switch that cannot apply is disabled only while off, so a stale "on" can still be turned off. */}
              <SwitchField
                id="activity_visibility"
                icon={History}
                label="Show my recent activity"
                description="Check-ins, event RSVPs, groups you join, trips you start and similar updates, as a feed on your profile. Off by default."
                checked={activityOn}
                disabled={onlyMe && !activityOn}
                note={activityNote}
                onChange={(v) => onPrivacyChange('activity_visibility', v ? 'friends' : 'private')}
              />
              <SwitchField
                id="decorate_avatar"
                icon={Flag}
                label="Decorate my avatar"
                description="Your flags as a ring around your avatar, wherever it shows, to whoever can see your flags. If you wear a hanky code, a pocket on your avatar too — only other opted-in 18+ members see that."
                checked={decorateOn}
                disabled={onlyMe && !decorateOn}
                note={onlyMe && !decorateOn ? 'Only you would see it.' : undefined}
                onChange={(v) => onPrivacyChange('decorate_avatar', v)}
              />
              <SwitchField
                id="open_web"
                icon={Rss}
                label="Open web"
                description="Publish your public posts as an Atom feed and let fediverse apps find you as @handle@queer.guide. Posts with content warnings are never included."
                checked={openWebOn}
                disabled={main !== 'public' && !openWebOn}
                note={
                  main !== 'public' && !openWebOn
                    ? 'Needs your profile set to Everyone.'
                    : undefined
                }
                onChange={(v) => onPrivacyChange('open_web', v)}
              />
              <SwitchField
                id="birthday_visibility"
                icon={Cake}
                label="Share birthday with friends"
                description="Friends see the month and day on their hub calendar. Your birth year and age are never shown."
                checked={ps.birthday_visibility === 'friends'}
                onChange={(v) => onPrivacyChange('birthday_visibility', v ? 'friends' : 'private')}
              />
              <SwitchField
                id="discreet_notifications"
                icon={BellOff}
                label="Discreet notifications"
                description="Lock-screen notifications and emails say only “New notification”: no names, no message text, and emails come from a neutral sender. Open the app to see what it is."
                checked={ps.discreet_notifications === true}
                onChange={(v) => onPrivacyChange('discreet_notifications', v)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Security */}
      {showSecurity && (
        <Card>
          <CardHeader>
            <CardTitle icon={Shield}>Security Settings</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div>
                <Label className="flex items-center gap-2.5">
                  <KeyRound size={18} aria-hidden className="shrink-0 text-muted-foreground" />
                  <span className="text-sm font-medium">Passkey Authentication</span>
                </Label>
                <p className="text-xs text-muted-foreground">
                  {hasPasskey
                    ? 'Passkey is enabled for secure login'
                    : 'Add a passkey for enhanced security'}
                </p>
              </div>
              <PasskeyButton mode="enroll" />
            </div>
            <div className="mt-4">
              <SwitchField
                id="login_alerts"
                icon={Mail}
                label="Email me about new sign-ins"
                description="When your account is signed in to from a device you have not used in 90 days. With discreet notifications on, the email says only “New notification”."
                checked={ps.login_alerts !== false}
                onChange={(v) => onPrivacyChange('login_alerts', v)}
              />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
