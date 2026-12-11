import type { ComponentType, ReactNode } from 'react';
import type { ProfileEditorSection } from '@/lib/profileEditing';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Briefcase,
  GraduationCap,
  Heart,
  Globe,
  Languages,
  Phone,
  Sparkles,
  UserRound,
} from '@/components/icons';
import { cleanLanguageCodes, languageName } from '@/lib/spokenLanguages';

interface SecureProfileViewerProps {
  profile: Record<string, unknown>;
  isOwnProfile: boolean;
  onEdit?: (section: ProfileEditorSection, privacyField?: string) => void;
}

type IconType = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-4 border-b border-border-hairline py-2 last:border-b-0">
      <Icon size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
      <dt className="w-28 shrink-0 text-13 text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-15 font-bold">{children}</dd>
    </div>
  );
}

// Visibility is enforced server-side: for other users' profiles the data comes
// from get_public_profile_safe, which only includes a field when the viewer is
// allowed to see it (per-field *_public flags, identity/relationships section
// visibility, friends checks). Presence of a value IS the authorization — the
// old client-side PrivacyGuard re-check ran against privacy_settings the RPC
// never returned, so permitted fields were never rendered for other viewers.
/** Everything the member wrote about themselves, as one card of facts. */
export function SecureProfileViewer({ profile, isOwnProfile, onEdit }: SecureProfileViewerProps) {
  const { isAdmin } = useAdminRoles();
  const { t, i18n } = useTranslation();

  if (!profile) return null;

  const str = (key: string) => {
    const v = profile[key];
    return typeof v === 'string' && v.trim() ? v : null;
  };

  const occupation = str('occupation');
  const education = str('education');
  const website = str('website');
  const phone = str('phone');
  const genderIdentity = str('gender_identity');
  const sexualOrientation = str('sexual_orientation');
  const relationshipStatus = str('current_relationship_status');
  const interests =
    Array.isArray(profile.interests) && profile.interests.length > 0
      ? (profile.interests as string[])
      : null;

  const hasSensitive = genderIdentity || sexualOrientation || relationshipStatus;
  const languages = cleanLanguageCodes(profile.languages);
  const locale = i18n.resolvedLanguage ?? 'en';
  const hasFacts =
    occupation || education || languages.length > 0 || website || phone || hasSensitive;

  // Empty sections are noise: the owner gets one prompt, visitors get nothing.
  if (!hasFacts && !interests) {
    return isOwnProfile ? (
      <p className="rounded-container bg-card p-6 text-muted-foreground shadow-soft">
        {t('profile.about.empty', { defaultValue: 'Nothing about you here yet.' })}{' '}
        <LocalizedLink to="/settings/profile" className="underline underline-offset-4">
          {t('profile.about.addDetails', { defaultValue: 'Add details' })}
        </LocalizedLink>{' '}
        {t('profile.about.or', { defaultValue: 'or' })}{' '}
        <LocalizedLink to="/settings/identity" className="underline underline-offset-4">
          {t('profile.about.identity', { defaultValue: 'identity' })}
        </LocalizedLink>
        .
      </p>
    ) : null;
  }

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-sans text-title font-bold">
          {t('profile.about.title', { defaultValue: 'About' })}
        </h2>
        {isOwnProfile && onEdit && (
          <Button variant="ghost" size="sm" onClick={() => onEdit('profile', 'occupation')}>
            {t('profile.about.edit', { defaultValue: 'Edit' })}
          </Button>
        )}
      </div>

      {hasFacts && (
        <dl className="m-0 flex flex-col">
          {occupation && (
            <Row icon={Briefcase} label={t('profile.about.work', { defaultValue: 'Work' })}>
              {occupation}
            </Row>
          )}
          {education && (
            <Row
              icon={GraduationCap}
              label={t('profile.about.studied', { defaultValue: 'Studied' })}
            >
              {education}
            </Row>
          )}
          {languages.length > 0 && (
            <Row icon={Languages} label={t('profile.about.speaks', { defaultValue: 'Speaks' })}>
              {languages.map((code) => languageName(code, locale)).join(', ')}
            </Row>
          )}
          {/* Identity & relationship details — the server only returns these
              when the profile's identity/relationships visibility allows this
              viewer. */}
          {genderIdentity && (
            <Row icon={UserRound} label={t('profile.about.gender', { defaultValue: 'Gender' })}>
              {genderIdentity}
            </Row>
          )}
          {sexualOrientation && (
            <Row
              icon={Sparkles}
              label={t('profile.about.orientation', { defaultValue: 'Orientation' })}
            >
              {sexualOrientation}
            </Row>
          )}
          {relationshipStatus && (
            <Row
              icon={Heart}
              label={t('profile.about.relationship', { defaultValue: 'Relationship' })}
            >
              {relationshipStatus}
            </Row>
          )}
          {website && (
            <Row icon={Globe} label={t('profile.about.website', { defaultValue: 'Website' })}>
              <a
                href={website}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline underline-offset-4"
              >
                {website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
              </a>
            </Row>
          )}
          {phone && (
            <Row icon={Phone} label={t('profile.about.phone', { defaultValue: 'Phone' })}>
              {phone}
            </Row>
          )}
        </dl>
      )}

      {interests && (
        <div className="flex flex-col gap-2">
          <h3 className="text-2xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('profile.about.into', { defaultValue: 'Into' })}
          </h3>
          <ul className="flex flex-wrap gap-2">
            {interests.map((interest, index) => (
              <li
                key={`${interest}-${index}`}
                className="rounded-full bg-muted px-2.5 py-1 text-13 font-bold"
              >
                {interest}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isOwnProfile && onEdit && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-13 text-muted-foreground">
          <button
            type="button"
            className="min-h-0 underline underline-offset-4 hover:text-foreground"
            onClick={() => onEdit('identity')}
          >
            {t('profile.about.editIdentity', { defaultValue: 'Edit identity' })}
          </button>
          <button
            type="button"
            className="min-h-0 underline underline-offset-4 hover:text-foreground"
            onClick={() => onEdit('privacy', 'identity_visibility')}
          >
            {t('profile.about.whoCanSee', { defaultValue: 'Who can see this' })}
          </button>
        </p>
      )}

      {hasSensitive && !isOwnProfile && isAdmin && (
        <div className="flex flex-col gap-2 rounded-element border border-destructive bg-destructive/10 p-4">
          <Badge variant="destructive" className="w-fit">
            {t('profile.about.adminAccess', { defaultValue: 'Admin access' })}
          </Badge>
          <p className="text-sm font-medium text-destructive">
            {t('profile.about.adminNotice', {
              defaultValue:
                'Admin access: this sensitive information is logged and monitored for security compliance.',
            })}
          </p>
        </div>
      )}
    </Card>
  );
}
