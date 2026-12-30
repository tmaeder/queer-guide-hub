import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ClipboardList, PenLine, Quote, User as UserIcon } from '@/components/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { SocialLinksManager } from '@/components/profile/SocialLinksManager';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { PronounCombobox } from '@/components/ui/pronoun-combobox';
import { ProfessionAutocomplete } from '@/components/ui/profession-autocomplete';
import { FormField } from './fields';
import { SpokenLanguagesField } from './SpokenLanguagesField';
import { getMinAgeDate, isValidDob } from '@/types/profileForm';
import type { ProfileFormData } from '@/types/profileForm';
import type { Profile } from '@/hooks/useProfile';
import type { User } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';

interface BasicInfoTabProps {
  formData: ProfileFormData;
  profile: Profile | null | undefined;
  user: User;
  onChange: (field: string, value: string) => void;
  onPronounTagsChange: (tags: string[]) => void;
  /** Spoken languages (profiles.languages, ISO codes). */
  onLanguagesChange?: (codes: string[]) => void;
  /** Writes privacy_settings keys (used for the age opt-in under the date of birth). */
  onPrivacyChange?: (field: string, value: string | boolean) => void;
}

export function BasicInfoTab({
  formData,
  profile,
  user,
  onChange,
  onPronounTagsChange,
  onLanguagesChange,
  onPrivacyChange,
}: BasicInfoTabProps) {
  const { t } = useTranslation();
  const minAgeDate = getMinAgeDate();
  void user; // kept in the prop contract for sheet parents; avatar moved to the identity card

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle icon={UserIcon}>
            {t('settings.basicInfo.nameTitle', { defaultValue: 'Name' })}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <FormField
              id="first_name"
              label={t('settings.basicInfo.firstName', { defaultValue: 'First name' })}
              value={formData.first_name}
              onChange={(v) => onChange('first_name', v)}
            />
            <FormField
              id="last_name"
              label={t('settings.basicInfo.lastName', { defaultValue: 'Last name' })}
              value={formData.last_name}
              onChange={(v) => onChange('last_name', v)}
            />
            <FormField
              id="chosen_name"
              label={t('settings.basicInfo.preferredName', { defaultValue: 'Preferred name' })}
              value={formData.chosen_name}
              onChange={(v) => onChange('chosen_name', v)}
              placeholder={t('settings.basicInfo.preferredNamePlaceholder', {
                defaultValue: 'If different',
              })}
            />
          </div>
          <FormField
            id="name_pronunciation"
            label={t('settings.basicInfo.pronunciation', { defaultValue: 'How to say it' })}
            value={formData.name_pronunciation}
            onChange={(v) => onChange('name_pronunciation', v)}
            placeholder={t('settings.basicInfo.pronunciationPlaceholder', {
              defaultValue: 'e.g. toe-BEE-us',
            })}
          />
        </CardContent>
      </Card>

      {/* Public identity is the @username handle (Sign-in & security);
          there is no separate display name. */}
      <Card>
        <CardHeader>
          <CardTitle icon={Quote}>
            {t('settings.basicInfo.pronouns', { defaultValue: 'Pronouns' })}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t('settings.basicInfo.pronounsHint', {
              defaultValue: 'Who sees them is set under Privacy.',
            })}
          </p>
        </CardHeader>
        <CardContent>
          <Label htmlFor="pronouns" className="sr-only">
            {t('settings.basicInfo.pronouns', { defaultValue: 'Pronouns' })}
          </Label>
          <PronounCombobox
            id="pronouns"
            value={formData.pronoun_tags}
            onValueChange={onPronounTagsChange}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle icon={PenLine}>
            {t('settings.basicInfo.aboutMe', { defaultValue: 'About me' })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FormField
            id="bio"
            label={t('settings.basicInfo.aboutMe', { defaultValue: 'About me' })}
            hideLabel
            value={formData.bio}
            onChange={(v) => onChange('bio', v)}
            placeholder={t('settings.basicInfo.aboutMePlaceholder', {
              defaultValue: 'A few lines about you.',
            })}
            multiline
            rows={4}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle icon={ClipboardList}>
            {t('settings.basicInfo.detailsTitle', { defaultValue: 'Details' })}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <LocationAutocomplete
            value={formData.location}
            label={t('profile.location', 'Location')}
            // The database keeps only city and country, so show that on selection.
            onChange={(value, _coordinates, place) =>
              onChange(
                'location',
                place?.city && place.country ? `${place.city}, ${place.country}` : value,
              )
            }
            placeholder={t('settings.basicInfo.locationPlaceholder', {
              defaultValue: 'City, country',
            })}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="date_of_birth">
              {t('settings.basicInfo.dateOfBirth', { defaultValue: 'Date of birth (18+)' })}
            </Label>
            <Input
              id="date_of_birth"
              type="date"
              value={formData.date_of_birth || ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val || isValidDob(val)) onChange('date_of_birth', val || '');
              }}
              max={minAgeDate.toISOString().split('T')[0]}
              min="1900-01-01"
            />
            <label
              htmlFor="show_age"
              className="mt-1 flex items-start gap-2 text-sm aria-disabled:opacity-60"
              aria-disabled={!formData.date_of_birth}
            >
              <Checkbox
                id="show_age"
                className="mt-0.5"
                checked={
                  !!formData.date_of_birth && formData.privacy_settings?.age_visibility === 'public'
                }
                disabled={!formData.date_of_birth || !onPrivacyChange}
                onCheckedChange={(c) =>
                  onPrivacyChange?.('age_visibility', c === true ? 'public' : 'private')
                }
              />
              <span>
                {t('settings.basicInfo.showAge', { defaultValue: 'Show my age on my profile' })}
                <span className="block text-13 text-muted-foreground">
                  {t('settings.basicInfo.showAgeHint', {
                    defaultValue: 'Only your age is shown, never your date of birth.',
                  })}
                </span>
              </span>
            </label>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="occupation">
              {t('settings.basicInfo.occupation', { defaultValue: 'Occupation' })}
            </Label>
            <ProfessionAutocomplete
              id="occupation"
              value={formData.occupation}
              onValueChange={(v) => onChange('occupation', v)}
              placeholder={t('settings.basicInfo.occupationPlaceholder', {
                defaultValue: 'Pick one or type your own',
              })}
            />
          </div>
          <FormField
            id="education"
            label={t('settings.basicInfo.education', { defaultValue: 'Education' })}
            value={formData.education}
            onChange={(v) => onChange('education', v)}
          />
          {onLanguagesChange && (
            <div className="flex flex-col gap-1 md:col-span-2">
              <Label htmlFor="spoken_languages">
                {t('settings.basicInfo.languages', { defaultValue: 'Languages I speak' })}
              </Label>
              <SpokenLanguagesField
                id="spoken_languages"
                value={formData.languages ?? []}
                onValueChange={onLanguagesChange}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Social Links */}
      <SocialLinksManager
        initialSocialLinks={
          profile?.social_links &&
          typeof profile.social_links === 'object' &&
          !Array.isArray(profile.social_links)
            ? profile.social_links
            : {}
        }
        initialSocialAccounts={(profile as { social_accounts?: unknown })?.social_accounts}
        onUpdate={() => {
          // Deliberately empty, and NOT a missing persist. SocialLinksManager
          // writes `social_accounts` + `social_links` to `profiles` itself in
          // its own `save()` and only then fires this, so `onUpdate` is a
          // post-save notification — nothing is dropped here. The previous TODO
          // said the parent "doesn't catch" and read as data loss, which sent
          // this review hunting a bug that was somewhere else entirely: the real
          // defect was that `authenticated` held no UPDATE grant on either
          // column after 20540101100000, so every save failed 42501 behind a
          // generic toast (fixed in 99991793214012).
          //
          // Adding a parent-side write would make this a SECOND writer of the
          // same two columns, which is the hazard this repo keeps paying for.
          // If the editor ever needs to re-render from the saved values, refetch
          // through `get_my_profile()` rather than writing again.
        }}
      />
    </div>
  );
}
