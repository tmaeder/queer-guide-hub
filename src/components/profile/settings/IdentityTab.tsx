import { cn } from '@/lib/utils';
import legacyProfileOptions from '@/config/legacyProfileTaxonomySeeds.json';
import { referenceTaxonomyRows } from '@/lib/referenceTaxonomyStore';
import { useReferenceTaxonomy } from '@/hooks/useReferenceTaxonomy';
import { useClassificationOptions } from '@/hooks/useManagedOptions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SelectField } from './fields';
import {
  Accessibility,
  Briefcase,
  CircleDashed,
  Compass,
  DoorClosed,
  DoorOpen,
  EyeOff,
  Fingerprint,
  Flag,
  Globe,
  Heart,
  HeartHandshake,
  Home,
  Lightbulb,
  Minus,
  Network,
  Repeat,
  Shuffle,
  Sparkles,
  User,
  Users,
} from '@/components/icons';
import { Trans, useTranslation } from 'react-i18next';
import { PRIDE_FLAGS, flagById } from '@/lib/flags';
import { FlagSwatch } from '@/components/tags/FlagSwatch';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { ProfileFormData, ComingOutStatus } from '@/types/profileForm';
import { HankySignalSettings } from '@/components/cultural/HankySignalSettings';
import { MyLinesSettings } from '@/components/cultural/MyLinesSettings';

const MAX_IDENTITY_FLAGS = 8;

function flag(id: string) {
  const f = flagById(id);
  return f ? <FlagSwatch flag={f} decorative className="h-3 w-5 border" /> : undefined;
}
const icon = (Icon: typeof Heart) => <Icon size={16} aria-hidden="true" />;

/** Closest curated flag per option. Romantic orientations have no flags of their
 *  own in the set, so the aro spectrum takes the aromantic flag (its grey stripe
 *  is grey-aromantic people) and bi/pan take the bi/pan flags. */
const GENDER_FLAGS = {
  non_binary: flag('nonbinary-pride'),
  genderfluid: flag('genderfluid-pride'),
  genderqueer: flag('genderqueer-pride'),
  agender: flag('agender-pride'),
  transgender_woman: flag('transgender-pride'),
  transgender_man: flag('transgender-pride'),
};
const ORIENTATION_FLAGS = {
  gay: flag('rainbow-pride'),
  lesbian: flag('lesbian-pride'),
  bisexual: flag('bisexual-pride'),
  pansexual: flag('pansexual-pride'),
  asexual: flag('asexual-pride'),
  demisexual: flag('demisexual-pride'),
  queer: flag('rainbow-pride'),
};
const ROMANTIC_FLAGS = {
  homoromantic: flag('rainbow-pride'),
  biromantic: flag('bisexual-pride'),
  panromantic: flag('pansexual-pride'),
  aromantic: flag('aromantic-pride'),
  demiromantic: flag('aromantic-pride'),
  greyromantic: flag('aromantic-pride'),
  queerplatonic: flag('rainbow-pride'),
};
const RELATIONSHIP_STATUS_ICONS = {
  single: icon(User),
  taken: icon(Heart),
  its_complicated: icon(Shuffle),
  open_to_explore: icon(Compass),
  prefer_not_to_say: icon(EyeOff),
};
const RELATIONSHIP_STYLE_ICONS = {
  monogamous: icon(Heart),
  polyamorous: icon(Users),
  relationship_anarchist: icon(Network),
  open_relationship: icon(DoorOpen),
  swinging: icon(Repeat),
  exploring: icon(Compass),
  prefer_not_to_say: icon(EyeOff),
};
const COMING_OUT_ICONS = {
  out: icon(DoorOpen),
  partially_out: icon(CircleDashed),
  not_out: icon(DoorClosed),
  not_applicable: icon(Minus),
};

// Stored values only; labels are built (translated) inside the component.
const GENDER_VALUES = [
  'woman',
  'man',
  'non_binary',
  'genderfluid',
  'agender',
  'bigender',
  'genderqueer',
  'demigender',
  'transgender_woman',
  'transgender_man',
  'two_spirit',
  'questioning',
  'prefer_not_to_say',
  'other',
];
const ORIENTATION_VALUES = [
  'straight',
  'gay',
  'lesbian',
  'bisexual',
  'pansexual',
  'asexual',
  'demisexual',
  'queer',
  'questioning',
  'prefer_not_to_say',
  'other',
];
const CHOSEN_FAMILY_VALUES = [
  'involved',
  'building',
  'seeking',
  'not_applicable',
  'prefer_not_to_say',
];
const COMING_OUT_VALUES = ['out', 'partially_out', 'not_out', 'not_applicable'];
const ROMANTIC_ORIENTATION_VALUES = [
  'heteroromantic',
  'homoromantic',
  'biromantic',
  'panromantic',
  'aromantic',
  'demiromantic',
  'greyromantic',
  'queerplatonic',
  'questioning',
  'prefer_not_to_say',
  'other',
];
const RELATIONSHIP_STATUS_VALUES = [
  'single',
  'taken',
  'its_complicated',
  'open_to_explore',
  'prefer_not_to_say',
];
const RELATIONSHIP_STYLE_VALUES = [
  'monogamous',
  'polyamorous',
  'relationship_anarchist',
  'open_relationship',
  'swinging',
  'exploring',
  'prefer_not_to_say',
];

interface IdentityTabProps {
  formData: ProfileFormData;
  onChange: (field: string, value: string) => void;
  onComingOutChange: (area: keyof ComingOutStatus, value: string) => void;
  onFlagsChange: (flags: string[]) => void;
  /** Onboarding: identity and flags only. Coming out, relationships and disability stay in Settings. */
  essentials?: boolean;
}

function FlagPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (flags: string[]) => void;
}) {
  useReferenceTaxonomy('pride_flag');

  const { t } = useTranslation();
  const atCap = selected.length >= MAX_IDENTITY_FLAGS;

  const toggle = (id: string) => {
    if (selected.includes(id)) {
      onChange(selected.filter((f) => f !== id));
    } else if (!atCap) {
      onChange([...selected, id]);
    }
  };

  return (
    <div
      className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-2"
      role="group"
      aria-label={t('settings.identity.prideFlagsAria', { defaultValue: 'Pride flags' })}
    >
      {PRIDE_FLAGS.filter((flag) => {
        const terms = referenceTaxonomyRows('pride_flag');
        return (
          !terms ||
          selected.includes(flag.id) ||
          terms.some((term) => term.value === flag.id && term.is_active)
        );
      }).map((flag) => {
        const active = selected.includes(flag.id);
        const disabled = !active && atCap;
        const name = t(flag.nameKey, flag.nameEn);
        return (
          <button
            key={flag.id}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => toggle(flag.id)}
            title={name}
            className={cn(
              'flex min-h-0 w-24 shrink-0 snap-start flex-col items-center gap-1.5 rounded-element px-1 pb-2 pt-2.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
              active ? 'bg-foreground text-background' : 'bg-muted hover:bg-surface-container-high',
            )}
          >
            <FlagSwatch flag={flag} decorative className="h-8 w-14 border" />
            {/* "Pride Flag" repeats on every tile; the swatch already says it. */}
            <span className="w-full text-center leading-tight">
              {name.replace(/ (Pride )?Flag$/, '')}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function IdentityTab({
  formData,
  onChange,
  onComingOutChange,
  onFlagsChange,
  essentials = false,
}: IdentityTabProps) {
  const { t } = useTranslation();
  const optionLabels: Record<string, string> = {
    woman: t('settings.identity.options.woman', { defaultValue: 'Woman' }),
    man: t('settings.identity.options.man', { defaultValue: 'Man' }),
    non_binary: t('settings.identity.options.nonBinary', { defaultValue: 'Non-binary' }),
    genderfluid: t('settings.identity.options.genderfluid', { defaultValue: 'Genderfluid' }),
    agender: t('settings.identity.options.agender', { defaultValue: 'Agender' }),
    bigender: t('settings.identity.options.bigender', { defaultValue: 'Bigender' }),
    genderqueer: t('settings.identity.options.genderqueer', { defaultValue: 'Genderqueer' }),
    demigender: t('settings.identity.options.demigender', { defaultValue: 'Demigender' }),
    transgender_woman: t('settings.identity.options.transgenderWoman', {
      defaultValue: 'Transgender woman',
    }),
    transgender_man: t('settings.identity.options.transgenderMan', {
      defaultValue: 'Transgender man',
    }),
    two_spirit: t('settings.identity.options.twoSpirit', { defaultValue: 'Two-Spirit' }),
    questioning: t('settings.identity.options.questioning', { defaultValue: 'Questioning' }),
    prefer_not_to_say: t('settings.identity.options.preferNotToSay', {
      defaultValue: 'Prefer not to say',
    }),
    other: t('settings.identity.options.other', { defaultValue: 'Other' }),
    straight: t('settings.identity.options.straight', { defaultValue: 'Straight' }),
    gay: t('settings.identity.options.gay', { defaultValue: 'Gay' }),
    lesbian: t('settings.identity.options.lesbian', { defaultValue: 'Lesbian' }),
    bisexual: t('settings.identity.options.bisexual', { defaultValue: 'Bisexual' }),
    pansexual: t('settings.identity.options.pansexual', { defaultValue: 'Pansexual' }),
    asexual: t('settings.identity.options.asexual', { defaultValue: 'Asexual' }),
    demisexual: t('settings.identity.options.demisexual', { defaultValue: 'Demisexual' }),
    queer: t('settings.identity.options.queer', { defaultValue: 'Queer' }),
    involved: t('settings.identity.options.chosenFamilyInvolved', {
      defaultValue: 'Involved in chosen family',
    }),
    building: t('settings.identity.options.chosenFamilyBuilding', {
      defaultValue: 'Building chosen family',
    }),
    seeking: t('settings.identity.options.chosenFamilySeeking', {
      defaultValue: 'Seeking chosen family',
    }),
    not_applicable: t('settings.identity.options.notApplicable', {
      defaultValue: 'Not applicable',
    }),
    out: t('settings.identity.options.out', { defaultValue: 'Out' }),
    partially_out: t('settings.identity.options.partiallyOut', { defaultValue: 'Partially out' }),
    not_out: t('settings.identity.options.notOut', { defaultValue: 'Not out' }),
    heteroromantic: t('settings.identity.options.heteroromantic', {
      defaultValue: 'Heteroromantic',
    }),
    homoromantic: t('settings.identity.options.homoromantic', { defaultValue: 'Homoromantic' }),
    biromantic: t('settings.identity.options.biromantic', { defaultValue: 'Biromantic' }),
    panromantic: t('settings.identity.options.panromantic', { defaultValue: 'Panromantic' }),
    aromantic: t('settings.identity.options.aromantic', { defaultValue: 'Aromantic' }),
    demiromantic: t('settings.identity.options.demiromantic', { defaultValue: 'Demiromantic' }),
    greyromantic: t('settings.identity.options.greyromantic', { defaultValue: 'Greyromantic' }),
    queerplatonic: t('settings.identity.options.queerplatonic', {
      defaultValue: 'Queerplatonic',
    }),
    single: t('settings.identity.options.single', { defaultValue: 'Single' }),
    taken: t('settings.identity.options.taken', { defaultValue: 'Taken' }),
    its_complicated: t('settings.identity.options.itsComplicated', {
      defaultValue: "It's complicated",
    }),
    open_to_explore: t('settings.identity.options.openToExplore', {
      defaultValue: 'Open to explore',
    }),
    monogamous: t('settings.identity.options.monogamous', { defaultValue: 'Monogamous' }),
    polyamorous: t('settings.identity.options.polyamorous', { defaultValue: 'Polyamorous' }),
    relationship_anarchist: t('settings.identity.options.relationshipAnarchist', {
      defaultValue: 'Relationship anarchist',
    }),
    open_relationship: t('settings.identity.options.openRelationship', {
      defaultValue: 'Open relationship',
    }),
    swinging: t('settings.identity.options.swinging', { defaultValue: 'Swinging' }),
    exploring: t('settings.identity.options.exploring', { defaultValue: 'Exploring' }),
    yes: t('settings.identity.options.yes', { defaultValue: 'Yes' }),
    no: t('settings.identity.options.no', { defaultValue: 'No' }),
    self_diagnosed: t('settings.identity.options.selfDiagnosed', {
      defaultValue: 'Self diagnosed',
    }),
  };
  const options = (values: string[]) =>
    values.map((value) => ({ value, label: optionLabels[value] ?? value }));
  // Seed options live in a shared JSON; translate their labels here.
  const localized = (seed: { value: string; label: string }[]) =>
    seed.map((o) => ({ ...o, label: optionLabels[o.value] ?? o.label }));

  const genderOptions = useClassificationOptions(
    'gender',
    options(GENDER_VALUES),
    formData.gender_identity,
  );
  const orientationOptions = useClassificationOptions(
    'orientation',
    options(ORIENTATION_VALUES),
    formData.sexual_orientation,
  );
  const chosen_familyOptions = useClassificationOptions(
    'chosen_family',
    options(CHOSEN_FAMILY_VALUES),
    formData.chosen_family_status,
  );
  const coming_outOptions = useClassificationOptions(
    'coming_out',
    options(COMING_OUT_VALUES),
    Object.values(formData.coming_out_status),
  );
  const romantic_orientationOptions = useClassificationOptions(
    'romantic_orientation',
    options(ROMANTIC_ORIENTATION_VALUES),
    formData.romantic_orientation,
  );
  const relationship_statusOptions = useClassificationOptions(
    'relationship_status',
    options(RELATIONSHIP_STATUS_VALUES),
    formData.current_relationship_status,
  );
  const relationship_styleOptions = useClassificationOptions(
    'relationship_style',
    options(RELATIONSHIP_STYLE_VALUES),
    formData.relationship_style,
  );
  const disabilityOptions = useClassificationOptions(
    'profile_disability_status',
    localized(legacyProfileOptions.profile_disability_status),
    formData.disability_status,
  );
  const neurodivergenceOptions = useClassificationOptions(
    'profile_neurodivergent_status',
    localized(legacyProfileOptions.profile_neurodivergent_status),
    formData.neurodivergent_status,
  );
  const notAnswered = t('settings.identity.notAnswered', { defaultValue: 'Not answered' });
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle icon={Fingerprint}>
            {t('settings.identity.identityTitle', { defaultValue: 'Identity' })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <SelectField
              id="gender_identity"
              fieldIcon={icon(Sparkles)}
              icons={GENDER_FLAGS}
              label={t('settings.identity.genderIdentity', { defaultValue: 'Gender identity' })}
              value={formData.gender_identity}
              onChange={(v) => onChange('gender_identity', v)}
              options={genderOptions}
            />
            <SelectField
              id="sexual_orientation"
              fieldIcon={icon(Heart)}
              icons={ORIENTATION_FLAGS}
              label={t('settings.identity.sexualOrientation', {
                defaultValue: 'Sexual orientation',
              })}
              value={formData.sexual_orientation}
              onChange={(v) => onChange('sexual_orientation', v)}
              options={orientationOptions}
            />
            <SelectField
              id="romantic_orientation"
              fieldIcon={icon(HeartHandshake)}
              icons={ROMANTIC_FLAGS}
              label={t('settings.identity.romanticOrientation', {
                defaultValue: 'Romantic orientation',
              })}
              value={formData.romantic_orientation}
              onChange={(v) => onChange('romantic_orientation', v)}
              options={romantic_orientationOptions}
            />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle icon={Flag}>
            {t('settings.identity.flagsTitle', { defaultValue: 'Flags' })}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t('settings.identity.flagsDescription', {
              defaultValue:
                'Shown on your profile. Up to {{max}}. Who sees them, and whether they ring your avatar, is set under Privacy.',
              max: MAX_IDENTITY_FLAGS,
            })}
          </p>
        </CardHeader>
        <CardContent>
          <FlagPicker selected={formData.identity_flags} onChange={onFlagsChange} />
        </CardContent>
      </Card>
      {!essentials && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Adult scene signals</CardTitle>
            </CardHeader>
            <CardContent>
              <HankySignalSettings />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Visual culture preferences</CardTitle>
            </CardHeader>
            <CardContent>
              <MyLinesSettings />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle icon={DoorOpen}>
                {t('settings.identity.comingOutTitle', { defaultValue: 'Coming out' })}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {t('settings.identity.comingOutDescription', {
                  defaultValue:
                    'This information is private by default and only visible to people you choose.',
                })}
              </p>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <SelectField
                  id="coming_out_family"
                  fieldIcon={icon(Home)}
                  icons={COMING_OUT_ICONS}
                  label={t('settings.identity.comingOutFamily', { defaultValue: 'Family' })}
                  placeholder={notAnswered}
                  value={formData.coming_out_status.family}
                  onChange={(v) => onComingOutChange('family', v)}
                  options={coming_outOptions}
                />
                <SelectField
                  id="coming_out_friends"
                  fieldIcon={icon(Users)}
                  icons={COMING_OUT_ICONS}
                  label={t('settings.identity.comingOutFriends', { defaultValue: 'Friends' })}
                  placeholder={notAnswered}
                  value={formData.coming_out_status.friends}
                  onChange={(v) => onComingOutChange('friends', v)}
                  options={coming_outOptions}
                />

                <SelectField
                  id="coming_out_work"
                  fieldIcon={icon(Briefcase)}
                  icons={COMING_OUT_ICONS}
                  label={t('settings.identity.comingOutWork', { defaultValue: 'Work or school' })}
                  placeholder={notAnswered}
                  value={formData.coming_out_status.work}
                  onChange={(v) => onComingOutChange('work', v)}
                  options={coming_outOptions}
                />
                <SelectField
                  id="coming_out_public"
                  fieldIcon={icon(Globe)}
                  icons={COMING_OUT_ICONS}
                  label={t('settings.identity.comingOutPublic', { defaultValue: 'Public' })}
                  placeholder={notAnswered}
                  value={formData.coming_out_status.public}
                  onChange={(v) => onComingOutChange('public', v)}
                  options={coming_outOptions}
                />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle icon={HeartHandshake}>
                {t('settings.identity.relationshipsTitle', { defaultValue: 'Relationships' })}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                <Trans
                  i18nKey="settings.identity.relationshipsDescription"
                  defaults="Dating and intimacy preferences live in <1>Dating & 18+</1>."
                  components={{
                    1: (
                      <LocalizedLink
                        to="/settings/dating"
                        className="underline underline-offset-4"
                      />
                    ),
                  }}
                />
              </p>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <SelectField
                  id="current_relationship_status"
                  fieldIcon={icon(Heart)}
                  icons={RELATIONSHIP_STATUS_ICONS}
                  label={t('settings.identity.currentStatus', { defaultValue: 'Current status' })}
                  value={formData.current_relationship_status}
                  onChange={(v) => onChange('current_relationship_status', v)}
                  options={relationship_statusOptions}
                />
                <SelectField
                  id="relationship_style"
                  fieldIcon={icon(Network)}
                  icons={RELATIONSHIP_STYLE_ICONS}
                  label={t('settings.identity.relationshipStyle', {
                    defaultValue: 'Relationship style',
                  })}
                  value={formData.relationship_style}
                  onChange={(v) => onChange('relationship_style', v)}
                  options={relationship_styleOptions}
                />
                <SelectField
                  id="chosen_family_status"
                  fieldIcon={icon(Users)}
                  label={t('settings.identity.chosenFamily', { defaultValue: 'Chosen family' })}
                  value={formData.chosen_family_status}
                  onChange={(v) => onChange('chosen_family_status', v)}
                  options={chosen_familyOptions}
                />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle icon={Accessibility}>
                {t('settings.identity.disabilityTitle', {
                  defaultValue: 'Disability & neurodivergence',
                })}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {t('settings.identity.disabilityDescription', {
                  defaultValue:
                    'Optional. Shown with your identity, under the same Privacy setting.',
                })}
              </p>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <SelectField
                  id="disability_status"
                  fieldIcon={icon(Accessibility)}
                  label={t('settings.identity.disability', { defaultValue: 'Disability' })}
                  options={disabilityOptions}
                  value={formData.disability_status}
                  onChange={(v) => onChange('disability_status', v)}
                />
                <SelectField
                  id="neurodivergent_status"
                  fieldIcon={icon(Lightbulb)}
                  label={t('settings.identity.neurodivergence', {
                    defaultValue: 'Neurodivergence',
                  })}
                  options={neurodivergenceOptions}
                  value={formData.neurodivergent_status}
                  onChange={(v) => onChange('neurodivergent_status', v)}
                />
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
