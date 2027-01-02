import { GENDER_ICONS } from '@/lib/intimate/optionIcons';
import { useInterestVocabulary } from '@/hooks/useUserInterests';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Briefcase,
  Cake,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
} from '@/components/icons';
import {
  ActiveFilterChips,
  FilterMenuRow,
  FilterPopover,
  InlineMultiSelect,
  type FilterChip,
} from '@/components/people/FilterMenu';
import {
  UserFilters,
  ageRanges,
  educationLevels,
  genderIdentities,
} from '@/hooks/useUserDirectoryQuery';

interface UserDirectoryFiltersProps {
  filters: UserFilters;
  setFilters: React.Dispatch<React.SetStateAction<UserFilters>>;
  activeFiltersCount: number;
  clearAllFilters: () => void;
  isAuthed: boolean;
  /** Goes first in the filter row: the Dating toggle. */
  leading?: React.ReactNode;
  /** Hide the search box when the page above already has one (/search). */
  hideSearch?: boolean;
}

const VERIFIED = 'Verified profiles';
const BUSINESS = 'Business accounts';
const FACE_PHOTO = 'Face photos';

/** Filter values stay English (they are stored and sent as is); only their labels are translated. */
const VALUE_KEYS: Record<string, string> = {
  [VERIFIED]: 'memberList.verifiedOnly',
  [BUSINESS]: 'memberList.businessOnly',
  [FACE_PHOTO]: 'memberList.faceOnly',
  'High School': 'memberList.education.highSchool',
  'Some College': 'memberList.education.someCollege',
  "Bachelor's": 'memberList.education.bachelor',
  "Master's": 'memberList.education.master',
  PhD: 'memberList.education.phd',
  'Trade School': 'memberList.education.trade',
  Man: 'settings.identity.options.man',
  Woman: 'settings.identity.options.woman',
  'Non-binary': 'settings.identity.options.nonBinary',
  Genderfluid: 'settings.identity.options.genderfluid',
  Agender: 'settings.identity.options.agender',
  Other: 'settings.identity.options.other',
};

/**
 * The Everyone view's toolbar: search, then the same menu-button row the
 * Dating view uses (src/components/people/FilterMenu.tsx). Filters need an
 * account (their columns are not readable by anon), so visitors get search
 * only, as before.
 */
export const UserDirectoryFilters = ({
  filters,
  setFilters,
  activeFiltersCount,
  clearAllFilters,
  isAuthed,
  leading,
  hideSearch = false,
}: UserDirectoryFiltersProps) => {
  const { t } = useTranslation();
  // Shared picks only: the private `scene` group never matches other members.
  const { data: vocabulary = [] } = useInterestVocabulary();
  const interestTerms = vocabulary.filter((term) => !term.isPrivate);
  const interestName = (id: string) => interestTerms.find((term) => term.tagId === id)?.name ?? id;
  const set = <K extends keyof UserFilters>(key: K, value: UserFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));
  const one = (value: string) => (value && value !== 'all' ? [value] : []);

  const label = (value: string) => (VALUE_KEYS[value] ? t(VALUE_KEYS[value], value) : value);

  const moreCount =
    (filters.occupation ? 1 : 0) +
    (filters.education && filters.education !== 'all' ? 1 : 0) +
    (filters.isVerified ? 1 : 0) +
    (filters.isBusiness ? 1 : 0) +
    (filters.facePhotoOnly ? 1 : 0);

  const chips: FilterChip[] = [
    filters.location && {
      key: 'location',
      label: filters.location,
      remove: () => set('location', ''),
    },
    filters.ageRange &&
      filters.ageRange !== 'all' && {
        key: 'age',
        label: filters.ageRange,
        remove: () => set('ageRange', 'all'),
      },
    filters.genderIdentity &&
      filters.genderIdentity !== 'all' && {
        key: 'gender',
        label: label(filters.genderIdentity),
        remove: () => set('genderIdentity', 'all'),
      },
    ...filters.interests.map((id) => ({
      key: `interest:${id}`,
      label: interestName(id),
      remove: () =>
        set(
          'interests',
          filters.interests.filter((i) => i !== id),
        ),
    })),
    filters.occupation && {
      key: 'occupation',
      label: filters.occupation,
      remove: () => set('occupation', ''),
    },
    filters.education &&
      filters.education !== 'all' && {
        key: 'education',
        label: label(filters.education),
        remove: () => set('education', 'all'),
      },
    filters.isVerified && {
      key: 'verified',
      label: label(VERIFIED),
      remove: () => set('isVerified', false),
    },
    filters.isBusiness && {
      key: 'business',
      label: label(BUSINESS),
      remove: () => set('isBusiness', false),
    },
    filters.facePhotoOnly && {
      key: 'face-photo',
      label: label(FACE_PHOTO),
      remove: () => set('facePhotoOnly', false),
    },
  ].filter(Boolean) as FilterChip[];

  return (
    <section
      aria-label={t('pages.members.filtersLabel', 'Member filters')}
      className="flex min-w-0 flex-col gap-2"
    >
      <div className={hideSearch ? 'hidden' : 'relative min-w-0'}>
        <Search
          aria-hidden
          className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          placeholder={t('memberList.searchPlaceholder', 'Search by name, bio, or location…')}
          value={filters.searchQuery}
          onChange={(e) => set('searchQuery', e.target.value)}
          className="h-12 pl-10 text-base"
          aria-label={t('memberList.search', 'Search members')}
        />
      </div>

      {isAuthed && (
        <>
          <FilterMenuRow leading={leading}>
            <FilterPopover
              label={t('profile.location', 'Location')}
              icon={MapPin}
              count={filters.location ? 1 : 0}
              summary={filters.location || undefined}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="member-filter-location" className="text-xs text-muted-foreground">
                  {t('memberList.cityOrRegion', 'City or region')}
                </Label>
                <Input
                  id="member-filter-location"
                  value={filters.location}
                  onChange={(e) => set('location', e.target.value)}
                />
              </div>
            </FilterPopover>
            <FilterPopover
              label={t('profile.dating.age', 'Age')}
              icon={Cake}
              count={one(filters.ageRange).length}
              summary={one(filters.ageRange)[0]}
            >
              <InlineMultiSelect
                label={t('pages.professions.ageRange', 'Age range')}
                values={ageRanges}
                selected={one(filters.ageRange)}
                onChange={(v) => set('ageRange', v[0] ?? 'all')}
                single
                format={label}
              />
              <p className="mt-2 text-13 text-muted-foreground">
                {t('pages.members.ageFilterHint', {
                  defaultValue: 'Only members who show their age on their profile match.',
                })}
              </p>
            </FilterPopover>
            <FilterPopover
              label={t('profile.about.gender', 'Gender')}
              icon={Users}
              count={one(filters.genderIdentity).length}
              summary={one(filters.genderIdentity).map(label)[0]}
            >
              <InlineMultiSelect
                label={t('memberList.genderIdentity', 'Gender identity')}
                values={genderIdentities}
                icons={GENDER_ICONS}
                selected={one(filters.genderIdentity)}
                onChange={(v) => set('genderIdentity', v[0] ?? 'all')}
                single
                format={label}
              />
              <p className="mt-2 text-13 text-muted-foreground">
                {t('pages.members.genderFilterHint', {
                  defaultValue: 'Only members who show you their gender match.',
                })}
              </p>
            </FilterPopover>
            {interestTerms.length > 0 && (
              <FilterPopover
                label={t('profile.interests', 'Interests')}
                icon={Sparkles}
                count={filters.interests.length}
                wide
              >
                <InlineMultiSelect
                  label={t('profile.interests', 'Interests')}
                  values={interestTerms.map((term) => term.tagId)}
                  selected={filters.interests}
                  onChange={(v) => set('interests', v)}
                  format={interestName}
                />
                <p className="mt-2 text-13 text-muted-foreground">
                  {t('pages.members.interestFilterHint', {
                    defaultValue: 'Members who picked any of these and show their interests.',
                  })}
                </p>
              </FilterPopover>
            )}
            <FilterPopover
              label={t('common.more', 'More')}
              icon={SlidersHorizontal}
              count={moreCount}
              wide
            >
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label
                    htmlFor="member-filter-occupation"
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Briefcase size={12} aria-hidden />
                    {t('settings.basicInfo.occupation', 'Occupation')}
                  </Label>
                  <Input
                    id="member-filter-occupation"
                    value={filters.occupation}
                    onChange={(e) => set('occupation', e.target.value)}
                  />
                </div>
                <InlineMultiSelect
                  label={t('settings.basicInfo.education', 'Education')}
                  values={educationLevels}
                  selected={one(filters.education)}
                  onChange={(v) => set('education', v[0] ?? 'all')}
                  single
                  format={label}
                />
                <InlineMultiSelect
                  label={t('memberList.showOnly', 'Show only')}
                  values={[FACE_PHOTO, VERIFIED, BUSINESS]}
                  selected={[
                    ...(filters.facePhotoOnly ? [FACE_PHOTO] : []),
                    ...(filters.isVerified ? [VERIFIED] : []),
                    ...(filters.isBusiness ? [BUSINESS] : []),
                  ]}
                  onChange={(v) =>
                    setFilters((prev) => ({
                      ...prev,
                      facePhotoOnly: v.includes(FACE_PHOTO),
                      isVerified: v.includes(VERIFIED),
                      isBusiness: v.includes(BUSINESS),
                    }))
                  }
                  format={label}
                />
              </div>
            </FilterPopover>
          </FilterMenuRow>
          <ActiveFilterChips
            chips={activeFiltersCount > 0 ? chips : []}
            onClearAll={clearAllFilters}
          />
        </>
      )}
    </section>
  );
};
