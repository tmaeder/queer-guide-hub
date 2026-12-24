import { useUnsavedChanges } from '@/lib/unsavedChanges';
import { useSaveBarPart } from './saveBarContext';
import { useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Accessibility,
  ArrowUpDown,
  Calendar,
  Camera,
  CheckSquare,
  ChevronDown,
  Clock,
  Coffee,
  Crown,
  Dumbbell,
  EyeOff,
  Fingerprint,
  Flag,
  Flame,
  Hand,
  Handshake,
  Heart,
  HeartHandshake,
  Home,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Tag,
  User,
  Users,
  Volume2,
  type LucideIcon,
} from '@/components/icons';
import {
  useDatingMatchingSettings,
  useSaveDatingMatchingSettings,
} from '@/hooks/useDatingMatching';
import { useMyIntimateProfile, useUpsertIntimateProfile } from '@/hooks/useIntimateProfile';
import type { HankySide } from '@/hooks/useHankySignals';
import { HankyCodePicker } from '@/components/intimate/HankyCodePicker';
import { HankyHints } from '@/components/intimate/HankyHints';
import {
  CONNECTION_GOALS,
  CONNECTION_PRACTICES,
  MATCHING_FIELDS,
  matchingLabel,
  matchingSettingsError,
  type DatingMatchingSettings,
  type MatchingField,
  type PreferenceStrength,
} from '@/lib/intimate/matching';
import { cn } from '@/lib/utils';

type IconType = ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>;

/** Icons for the 'What I'm open to' chips. Values without one stay text-only. */
const CHOICE_ICONS: Partial<Record<string, IconType>> = {
  dates: Coffee,
  relationship: Heart,
  casual: Flame,
  queerplatonic: Sparkles,
  friendship: Users,
  chosen_family: Home,
  ask_before_touch: Hand,
  text_first: MessageCircle,
  slow_pace: Clock,
  step_free_meetup: Accessibility,
  quiet_meetup: Volume2,
  discreet_contact: EyeOff,
  no_public_photos: Camera,
};

const inputClass = 'w-full rounded-element border border-input bg-background p-2 text-sm';

const CRITERION_ICON: Record<MatchingField, LucideIcon> = {
  genders: Users,
  age_bands: Calendar,
  relationship_styles: HeartHandshake,
  relationship_statuses: Heart,
  goals: Handshake,
  positions: Shuffle,
  dynamics: Crown,
  activities: Sparkles,
  protection: ShieldCheck,
  practices: MessageCircle,
  body_types: Dumbbell,
  genitalia: User,
};

/** Criteria grouped so the long list reads as four short topics. */
const GROUPS: {
  id: 'basics' | 'relationships' | 'intimacy' | 'communication';
  icon: LucideIcon;
  keys: MatchingField[];
  extra?: 'basics' | 'intimacy';
}[] = [
  { id: 'basics', icon: User, keys: ['genders', 'age_bands'], extra: 'basics' },
  {
    id: 'relationships',
    icon: HeartHandshake,
    keys: ['relationship_styles', 'relationship_statuses', 'goals'],
  },
  {
    id: 'intimacy',
    icon: Flame,
    keys: ['positions', 'dynamics', 'activities', 'protection', 'body_types', 'genitalia'],
    extra: 'intimacy',
  },
  { id: 'communication', icon: MessageCircle, keys: ['practices'] },
];

const STRENGTHS: PreferenceStrength[] = ['any', 'preferred', 'required'];

const PRIVACY_TOGGLES: {
  key: keyof Pick<
    DatingMatchingSettings,
    | 'use_identity'
    | 'use_interests'
    | 'use_intimate'
    | 'use_checklist'
    | 'use_hanky'
    | 'use_culture'
  >;
  icon: LucideIcon;
}[] = [
  { key: 'use_identity', icon: Fingerprint },
  { key: 'use_interests', icon: Sparkles },
  { key: 'use_intimate', icon: Flame },
  { key: 'use_checklist', icon: CheckSquare },
  { key: 'use_hanky', icon: Tag },
  { key: 'use_culture', icon: Flag },
];

/** Labels for option values; anything not listed falls back to `matchingLabel`. */
function useOptionLabel() {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    woman: t('settings.dating.options.woman', { defaultValue: 'Woman' }),
    man: t('settings.dating.options.man', { defaultValue: 'Man' }),
    non_binary: t('settings.dating.options.nonBinary', { defaultValue: 'Non binary' }),
    genderfluid: t('settings.dating.options.genderfluid', { defaultValue: 'Genderfluid' }),
    agender: t('settings.dating.options.agender', { defaultValue: 'Agender' }),
    bigender: t('settings.dating.options.bigender', { defaultValue: 'Bigender' }),
    genderqueer: t('settings.dating.options.genderqueer', { defaultValue: 'Genderqueer' }),
    demigender: t('settings.dating.options.demigender', { defaultValue: 'Demigender' }),
    two_spirit: t('settings.dating.options.twoSpirit', { defaultValue: 'Two spirit' }),
    questioning: t('settings.dating.options.questioning', { defaultValue: 'Questioning' }),
    other: t('settings.dating.options.other', { defaultValue: 'Other' }),
    monogamous: t('settings.dating.options.monogamous', { defaultValue: 'Monogamous' }),
    polyamorous: t('settings.dating.options.polyamorous', { defaultValue: 'Polyamorous' }),
    relationship_anarchist: t('settings.dating.options.relationshipAnarchist', {
      defaultValue: 'Relationship anarchist',
    }),
    open_relationship: t('settings.dating.options.openRelationship', {
      defaultValue: 'Open relationship',
    }),
    swinging: t('settings.dating.options.swinging', { defaultValue: 'Swinging' }),
    exploring: t('settings.dating.options.exploring', { defaultValue: 'Exploring' }),
    single: t('settings.dating.options.single', { defaultValue: 'Single' }),
    taken: t('settings.dating.options.taken', { defaultValue: 'Taken' }),
    its_complicated: t('settings.dating.options.itsComplicated', {
      defaultValue: 'Its complicated',
    }),
    open_to_explore: t('settings.dating.options.openToExplore', {
      defaultValue: 'Open to explore',
    }),
    dates: t('settings.dating.options.dates', { defaultValue: 'Dates' }),
    relationship: t('settings.dating.options.relationship', { defaultValue: 'Relationship' }),
    casual: t('settings.dating.options.casual', { defaultValue: 'Casual intimacy' }),
    queerplatonic: t('settings.dating.options.queerplatonic', {
      defaultValue: 'Queerplatonic connection',
    }),
    friendship: t('settings.dating.options.friendship', { defaultValue: 'Friendship' }),
    chosen_family: t('settings.dating.options.chosenFamily', { defaultValue: 'Chosen family' }),
    top: t('settings.dating.options.top', { defaultValue: 'Top' }),
    bottom: t('settings.dating.options.bottom', { defaultValue: 'Bottom' }),
    vers: t('settings.dating.options.vers', { defaultValue: 'Versatile' }),
    'vers-top': t('settings.dating.options.versTop', { defaultValue: 'Vers-top' }),
    'vers-bottom': t('settings.dating.options.versBottom', { defaultValue: 'Vers-bottom' }),
    side: t('settings.dating.options.side', { defaultValue: 'Side' }),
    dom: t('settings.dating.options.dom', { defaultValue: 'Dominant' }),
    sub: t('settings.dating.options.sub', { defaultValue: 'Submissive' }),
    switch: t('settings.dating.options.switch', { defaultValue: 'Switch' }),
    oral: t('settings.dating.options.oral', { defaultValue: 'Oral' }),
    anal: t('settings.dating.options.anal', { defaultValue: 'Anal' }),
    kissing: t('settings.dating.options.kissing', { defaultValue: 'Kissing' }),
    fisting: t('settings.dating.options.fisting', { defaultValue: 'Fisting' }),
    rimming: t('settings.dating.options.rimming', { defaultValue: 'Rimming' }),
    toys: t('settings.dating.options.toys', { defaultValue: 'Toys' }),
    roleplay: t('settings.dating.options.roleplay', { defaultValue: 'Roleplay' }),
    public: t('settings.dating.options.public', { defaultValue: 'Public' }),
    group: t('settings.dating.options.group', { defaultValue: 'Group' }),
    cuddling: t('settings.dating.options.cuddling', { defaultValue: 'Cuddling' }),
    massage: t('settings.dating.options.massage', { defaultValue: 'Massage' }),
    sensual: t('settings.dating.options.sensual', { defaultValue: 'Sensual' }),
    rough: t('settings.dating.options.rough', { defaultValue: 'Rough' }),
    bondage: t('settings.dating.options.bondage', { defaultValue: 'Bondage' }),
    spanking: t('settings.dating.options.spanking', { defaultValue: 'Spanking' }),
    leather: t('settings.dating.options.leather', { defaultValue: 'Leather' }),
    rubber: t('settings.dating.options.rubber', { defaultValue: 'Rubber' }),
    edging: t('settings.dating.options.edging', { defaultValue: 'Edging' }),
    tantra: t('settings.dating.options.tantra', { defaultValue: 'Tantra' }),
    tickling: t('settings.dating.options.tickling', { defaultValue: 'Tickling' }),
    condoms_always: t('settings.dating.options.condomsAlways', {
      defaultValue: 'Condoms required',
    }),
    ask_before_touch: t('settings.dating.options.askBeforeTouch', {
      defaultValue: 'Ask before touching',
    }),
    text_first: t('settings.dating.options.textFirst', { defaultValue: 'Text before calling' }),
    slow_pace: t('settings.dating.options.slowPace', { defaultValue: 'Slow pace' }),
    step_free_meetup: t('settings.dating.options.stepFreeMeetup', {
      defaultValue: 'Meet somewhere step-free',
    }),
    quiet_meetup: t('settings.dating.options.quietMeetup', {
      defaultValue: 'Meet somewhere quiet',
    }),
    discreet_contact: t('settings.dating.options.discreetContact', {
      defaultValue: 'Keep contact discreet',
    }),
    no_public_photos: t('settings.dating.options.noPublicPhotos', {
      defaultValue: 'No public photos',
    }),
    slim: t('settings.dating.options.slim', { defaultValue: 'Slim' }),
    average: t('settings.dating.options.average', { defaultValue: 'Average' }),
    athletic: t('settings.dating.options.athletic', { defaultValue: 'Athletic' }),
    muscular: t('settings.dating.options.muscular', { defaultValue: 'Muscular' }),
    bear: t('settings.dating.options.bear', { defaultValue: 'Bear' }),
    chub: t('settings.dating.options.chub', { defaultValue: 'Chub' }),
    twink: t('settings.dating.options.twink', { defaultValue: 'Twink' }),
    otter: t('settings.dating.options.otter', { defaultValue: 'Otter' }),
    penis: t('settings.dating.options.penis', { defaultValue: 'Penis' }),
    vagina: t('settings.dating.options.vagina', { defaultValue: 'Vagina' }),
    intersex: t('settings.dating.options.intersex', { defaultValue: 'Intersex' }),
  };
  return (value: string) => labels[value] ?? matchingLabel(value);
}

/** `essentials`: onboarding shows the on/off choice, and what you offer and want only once dating is on. */
export function DatingMatchingEditor({ essentials = false }: { essentials?: boolean } = {}) {
  const { t, i18n } = useTranslation();
  const optionLabel = useOptionLabel();
  const { data, isLoading, error, refetch } = useDatingMatchingSettings();
  const save = useSaveDatingMatchingSettings();
  const { data: intimate } = useMyIntimateProfile();
  const upsertIntimate = useUpsertIntimateProfile();
  const [draft, setDraft] = useState<DatingMatchingSettings | null>(null);
  // Hanky colours someone must wear. Stored with the intimate profile
  // (dating_prefs.seeking.hanky), which the server applies as a must.
  const [hankyDraft, setHankyDraft] = useState<Record<string, HankySide> | null>(null);
  const settings = draft ?? data;
  const dirty = draft !== null || hankyDraft !== null;

  const groupTitles: Record<(typeof GROUPS)[number]['id'], string> = {
    basics: t('settings.dating.groups.basics', { defaultValue: 'Basics' }),
    relationships: t('settings.dating.groups.relationships', { defaultValue: 'Relationships' }),
    intimacy: t('settings.dating.groups.intimacy', { defaultValue: 'Intimacy' }),
    communication: t('settings.dating.groups.communication', {
      defaultValue: 'Communication & access',
    }),
  };
  const fieldLabels: Record<MatchingField, string> = {
    genders: t('settings.dating.fields.genders', { defaultValue: 'Genders I’m open to meeting' }),
    age_bands: t('settings.dating.fields.ageBands', { defaultValue: 'Age ranges' }),
    relationship_styles: t('settings.dating.fields.relationshipStyles', {
      defaultValue: 'Relationship styles I’m open to',
    }),
    relationship_statuses: t('settings.dating.fields.relationshipStatuses', {
      defaultValue: 'Relationship statuses I’m open to',
    }),
    goals: t('settings.dating.fields.goals', { defaultValue: 'Connections I want to share' }),
    positions: t('settings.dating.fields.positions', {
      defaultValue: 'Sexual positions I’m open to',
    }),
    dynamics: t('settings.dating.fields.dynamics', {
      defaultValue: 'Power dynamics I’m open to',
    }),
    activities: t('settings.dating.fields.activities', {
      defaultValue: 'Activities I want to share',
    }),
    protection: t('settings.dating.fields.protection', { defaultValue: 'Protection boundaries' }),
    practices: t('settings.dating.fields.practices', {
      defaultValue: 'Communication, access & discretion I need',
    }),
    body_types: t('settings.dating.fields.bodyTypes', { defaultValue: 'Body types' }),
    genitalia: t('settings.dating.fields.genitalia', { defaultValue: 'Anatomy' }),
  };
  const privacyLabels: Record<(typeof PRIVACY_TOGGLES)[number]['key'], string> = {
    use_identity: t('settings.dating.use.identity', {
      defaultValue: 'Gender, relationship answers and looking-for tags',
    }),
    use_interests: t('settings.dating.use.interests', { defaultValue: 'Hobbies and interests' }),
    use_intimate: t('settings.dating.use.intimate', {
      defaultValue: 'Intimate roles, interests, boundaries and body answers',
    }),
    use_checklist: t('settings.dating.use.checklist', {
      defaultValue: 'Interests & boundaries checklist',
    }),
    use_hanky: t('settings.dating.use.hanky', {
      defaultValue: 'Active hanky signals, for chemistry',
    }),
    use_culture: t('settings.dating.use.culture', {
      defaultValue: 'Flags and My Lines, for a small shared-culture bonus',
    }),
  };
  // `matchingSettingsError` is shared with the save hook and returns English;
  // map each message to its translation here.
  const errorText = (message: string) => {
    const field = MATCHING_FIELDS.find(
      (f) => message === `Choose at least one option for ${f.label.toLowerCase()}.`,
    );
    if (field) {
      const label = fieldLabels[field.key];
      return t('settings.dating.errors.chooseOption', {
        defaultValue: 'Choose at least one option for {{field}}.',
        field: (i18n.language ?? 'en').startsWith('en') ? label.toLowerCase() : label,
      });
    }
    const fixed: Record<string, string> = {
      'Affirm that you are 18 or older to enable dating discovery.': t(
        'settings.dating.errors.adult',
        { defaultValue: 'Affirm that you are 18 or older to enable dating discovery.' },
      ),
      'Choose a distance between 1 and 20,000 km.': t('settings.dating.errors.distance', {
        defaultValue: 'Choose a distance between 1 and 20,000 km.',
      }),
      'Choose a minimum or maximum height.': t('settings.dating.errors.height', {
        defaultValue: 'Choose a minimum or maximum height.',
      }),
      'Height must be between 50 and 300 cm.': t('settings.dating.errors.heightRange', {
        defaultValue: 'Height must be between 50 and 300 cm.',
      }),
      'Minimum height cannot exceed maximum height.': t('settings.dating.errors.heightOrder', {
        defaultValue: 'Minimum height cannot exceed maximum height.',
      }),
    };
    return fixed[message] ?? message;
  };

  // Saved by the section's one Save bar. Resolves to an error message, or null.
  const submit = async (): Promise<string | null> => {
    if (!settings) return null;
    const validationError = matchingSettingsError(settings);
    if (validationError) return errorText(validationError);
    try {
      if (draft) await save.mutateAsync(settings);
      if (hankyDraft) {
        // `seeking` now holds hanky only: genitals, age and body types live in
        // the rules above, so older keys are dropped rather than left unseen.
        await upsertIntimate.mutateAsync({
          dating_prefs: { ...(intimate?.dating_prefs ?? {}), seeking: { hanky: hankyDraft } },
        });
      }
      setDraft(null);
      setHankyDraft(null);
      return null;
    } catch (e) {
      return e instanceof Error
        ? e.message
        : t('settings.dating.saveError', {
            defaultValue: 'Could not save matching preferences. Please try again.',
          });
    }
  };
  useUnsavedChanges(
    'dating-matching',
    t('settings.dating.legend', { defaultValue: 'Matching preferences' }),
    dirty,
    submit,
  );
  useSaveBarPart(
    'dating-matching',
    t('settings.dating.legend', { defaultValue: 'Matching preferences' }),
    dirty,
    submit,
  );

  if (isLoading)
    return (
      <p role="status">
        {t('settings.dating.loading', { defaultValue: 'Loading matching preferences…' })}
      </p>
    );
  if (error || !settings)
    return (
      <div role="alert">
        <p>
          {t('settings.dating.loadError', {
            defaultValue: 'Matching preferences could not be loaded.',
          })}
        </p>
        <Button type="button" onClick={() => refetch()}>
          {t('settings.dating.tryAgain', { defaultValue: 'Try again' })}
        </Button>
      </div>
    );

  const savedHanky = (intimate?.dating_prefs?.seeking?.hanky ?? {}) as Record<string, HankySide>;
  const hanky = hankyDraft ?? savedHanky;
  // The hanky filter needs an 18+ intimate profile on both sides.
  const hankyAvailable = !!intimate?.consent_18plus_at;
  const setHanky = (variantId: string, side: HankySide | null) => {
    const next = { ...hanky };
    if (side) next[variantId] = side;
    else delete next[variantId];
    setHankyDraft(next);
  };
  const change = (patch: Partial<DatingMatchingSettings>) => {
    setDraft({ ...settings, ...patch });
  };
  const ruleChange = (key: MatchingField, strength: PreferenceStrength, values: string[]) => {
    change({ rules: { ...settings.rules, [key]: { strength, values } } });
  };

  return (
    <fieldset
      disabled={save.isPending || upsertIntimate.isPending}
      className="flex min-w-0 flex-col gap-6"
    >
      <legend className="sr-only">
        {t('settings.dating.legend', { defaultValue: 'Matching preferences' })}
      </legend>

      {/* 1. On or off. */}
      <Panel>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="flex items-center gap-2.5 font-sans text-title font-bold">
              <Heart size={18} aria-hidden className="shrink-0 text-muted-foreground" />
              {t('settings.dating.discovery.title', { defaultValue: 'Dating discovery' })}
            </h3>
            <p className="text-sm text-muted-foreground">
              {settings.dating_enabled
                ? t('settings.dating.discovery.shown', {
                    defaultValue: 'You are shown to members who also opted in.',
                  })
                : t('settings.dating.discovery.hidden', {
                    defaultValue: 'You are hidden. Your preferences are kept.',
                  })}
            </p>
          </div>
          <Switch
            aria-label={t('settings.dating.discovery.switch', {
              defaultValue: 'Show me in dating discovery',
            })}
            checked={settings.dating_enabled}
            onCheckedChange={(dating_enabled) => change({ dating_enabled })}
            className="mt-1"
          />
        </div>

        {settings.adult_consent_at ? (
          <p className="inline-flex items-center gap-1.5 text-13 text-muted-foreground">
            <ShieldCheck size={14} aria-hidden />{' '}
            {t('settings.dating.discovery.adultConfirmed', {
              defaultValue: 'You confirmed you are 18 or older.',
            })}
          </p>
        ) : (
          <label className="flex items-start gap-4 rounded-element bg-muted p-4 text-sm">
            <input
              className="mt-0.5 size-4 shrink-0 accent-foreground"
              type="checkbox"
              checked={false}
              onChange={(e) =>
                change({ adult_consent_at: e.target.checked ? new Date().toISOString() : null })
              }
            />
            <span>
              {t('settings.dating.discovery.adultConsent', {
                defaultValue: 'I am 18 or older and choose to use dating discovery',
              })}
            </span>
          </label>
        )}

        {/* An expiry date is a refinement; onboarding asks only on/off. */}
        {!essentials && (
          <label className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span className="font-bold">
              {t('settings.dating.discovery.visibleUntil', { defaultValue: 'Visible until' })}{' '}
              <span className="font-normal text-muted-foreground">
                {t('settings.dating.discovery.optional', { defaultValue: '(optional)' })}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <input
                className={cn(inputClass, 'sm:w-auto')}
                type="datetime-local"
                value={settings.active_until ? localDateTime(settings.active_until) : ''}
                onChange={(e) =>
                  change({
                    active_until: e.target.value ? new Date(e.target.value).toISOString() : null,
                  })
                }
              />
              {settings.active_until && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => change({ active_until: null })}
                >
                  {t('common.clear', 'Clear')}
                </Button>
              )}
            </span>
          </label>
        )}

        <p className="text-13 text-muted-foreground">
          {t('settings.dating.discovery.visibilityNote', {
            defaultValue:
              'Your profile visibility still applies: a private profile stays hidden, a friends-only profile is shown only to friends.',
          })}
        </p>
      </Panel>

      {(!essentials || settings.dating_enabled) && (
        <>
          {/* 2. What I offer. */}
          <Panel
            title={t('settings.dating.offer.title', { defaultValue: 'What I’m open to' })}
            icon={Handshake}
            description={t('settings.dating.offer.description', {
              defaultValue: 'Shown on your dating profile.',
            })}
          >
            <Choices
              label={t('settings.dating.offer.goals', {
                defaultValue: 'Connections I’m available for',
              })}
              icon={Handshake}
              options={CONNECTION_GOALS}
              selected={settings.connection_goals}
              onChange={(connection_goals) => change({ connection_goals })}
            />
            <Choices
              label={t('settings.dating.offer.practices', {
                defaultValue: 'Practices I can offer',
              })}
              icon={Hand}
              hint={t('settings.dating.offer.practicesHint', {
                defaultValue:
                  'Pick what you can respect. Disability, neurodivergence and coming-out answers are never used to guess these.',
              })}
              options={CONNECTION_PRACTICES}
              selected={settings.offered_practices}
              onChange={(offered_practices) => change({ offered_practices })}
            />
          </Panel>

          {/* 3. Who I want to meet. */}
          <Panel
            title={t('settings.dating.meet.title', { defaultValue: 'Who I want to meet' })}
            icon={Users}
            description={t('settings.dating.meet.description', {
              defaultValue:
                'Must: only people who match, and their musts apply to you too. Prefer: they are shown first. Missing answers never count as a match.',
            })}
          >
            <div className="flex flex-col gap-2">
              {GROUPS.map((group, index) => {
                const active =
                  group.keys.filter((k) => (settings.rules[k]?.strength ?? 'any') !== 'any')
                    .length +
                  (group.extra === 'basics'
                    ? Number(settings.distance_strength !== 'any') +
                      Number(settings.height_strength !== 'any')
                    : 0) +
                  (group.extra === 'intimacy' && Object.keys(hanky).length > 0 ? 1 : 0);
                return (
                  <Collapsible
                    key={group.id}
                    defaultOpen={index === 0}
                    className="rounded-element bg-muted"
                  >
                    <CollapsibleTrigger className="group flex w-full items-center justify-between gap-4 px-4 py-4 text-left">
                      <span className="flex items-center gap-2.5 text-15 font-bold">
                        <group.icon
                          size={18}
                          aria-hidden
                          className="shrink-0 text-muted-foreground"
                        />
                        {groupTitles[group.id]}
                      </span>
                      <span className="flex items-center gap-2 text-13 text-muted-foreground">
                        {active > 0
                          ? t('settings.dating.meet.activeCount', {
                              defaultValue: '{{count}} set',
                              count: active,
                            })
                          : t('settings.dating.meet.noPreferences', {
                              defaultValue: 'No preferences',
                            })}
                        <ChevronDown
                          size={16}
                          aria-hidden
                          className="transition-transform group-data-[state=open]:rotate-180"
                        />
                      </span>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="flex flex-col gap-2 px-2 pb-2">
                      {group.keys.map((key) => {
                        const field = MATCHING_FIELDS.find((f) => f.key === key)!;
                        const label = fieldLabels[key];
                        const rule = settings.rules[key] ?? {
                          strength: 'any' as const,
                          values: [],
                        };
                        return (
                          <Criterion
                            key={key}
                            label={label}
                            icon={CRITERION_ICON[key]}
                            strength={rule.strength}
                            onStrength={(strength) => ruleChange(key, strength, rule.values)}
                            summary={rule.values.map(optionLabel).join(', ')}
                          >
                            <Choices
                              label={t('settings.dating.meet.optionsLabel', {
                                defaultValue: '{{label}}: options',
                                label,
                              })}
                              hideLabel
                              hint={
                                'all' in field && field.all
                                  ? t('settings.dating.meet.hintAll', {
                                      defaultValue:
                                        'Every selected option must be met when it is a must.',
                                    })
                                  : t('settings.dating.meet.hintAny', {
                                      defaultValue: 'Any selected option counts.',
                                    })
                              }
                              options={field.options}
                              selected={rule.values}
                              onChange={(values) => ruleChange(key, rule.strength, values)}
                            />
                          </Criterion>
                        );
                      })}
                      {group.extra === 'intimacy' && hankyAvailable && (
                        <div className="flex flex-col gap-4 rounded-element bg-card p-4">
                          <div>
                            <p className="text-sm font-bold">
                              {t('settings.dating.meet.hankyTitle', { defaultValue: 'Hanky code' })}
                            </p>
                            <p className="text-13 text-muted-foreground">
                              {t('settings.dating.meet.hankyDescription', {
                                defaultValue:
                                  'A must: people need to wear one of these. Left pocket for someone who gives or tops, right for someone who receives or bottoms.',
                              })}
                            </p>
                          </div>
                          <HankyCodePicker value={hanky} onChange={setHanky} />
                          <HankyHints
                            wanted={hanky}
                            onFix={(variantId, side) => setHanky(variantId, side)}
                          />
                        </div>
                      )}
                      {group.extra === 'basics' && (
                        <>
                          <Criterion
                            label={t('settings.dating.meet.distance', { defaultValue: 'Distance' })}
                            icon={MapPin}
                            strength={settings.distance_strength}
                            onStrength={(distance_strength) => change({ distance_strength })}
                            summary={
                              settings.max_distance_km ? `${settings.max_distance_km} km` : ''
                            }
                          >
                            <label className="flex items-center gap-2 text-sm">
                              {t('settings.dating.meet.upTo', { defaultValue: 'Up to' })}
                              <input
                                className={cn(inputClass, 'w-28')}
                                type="number"
                                min={1}
                                max={20000}
                                value={settings.max_distance_km ?? ''}
                                onChange={(e) =>
                                  change({ max_distance_km: numberOrNull(e.target.value) })
                                }
                              />
                              km
                            </label>
                            <p className="text-13 text-muted-foreground">
                              {t('settings.dating.meet.distanceNote', {
                                defaultValue:
                                  'From your discovery, travel or home city, approximately. Exact GPS is never used.',
                              })}
                            </p>
                          </Criterion>
                          <Criterion
                            label={t('settings.dating.meet.height', { defaultValue: 'Height' })}
                            icon={ArrowUpDown}
                            strength={settings.height_strength}
                            onStrength={(height_strength) => change({ height_strength })}
                            summary={
                              settings.min_height_cm || settings.max_height_cm
                                ? `${settings.min_height_cm ?? '…'}–${settings.max_height_cm ?? '…'} cm`
                                : ''
                            }
                          >
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <input
                                aria-label={t('settings.dating.meet.minHeight', {
                                  defaultValue: 'Minimum height (cm)',
                                })}
                                className={cn(inputClass, 'w-24')}
                                type="number"
                                min={50}
                                max={300}
                                value={settings.min_height_cm ?? ''}
                                onChange={(e) =>
                                  change({ min_height_cm: numberOrNull(e.target.value) })
                                }
                              />
                              {t('settings.dating.meet.to', { defaultValue: 'to' })}
                              <input
                                aria-label={t('settings.dating.meet.maxHeight', {
                                  defaultValue: 'Maximum height (cm)',
                                })}
                                className={cn(inputClass, 'w-24')}
                                type="number"
                                min={50}
                                max={300}
                                value={settings.max_height_cm ?? ''}
                                onChange={(e) =>
                                  change({ max_height_cm: numberOrNull(e.target.value) })
                                }
                              />
                              cm
                            </div>
                          </Criterion>
                        </>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </div>
            <p className="text-13 text-muted-foreground">
              {t('settings.dating.meet.signalsNote', {
                defaultValue:
                  'Orientation labels, pronouns and pride flags never imply attraction. Coming-out status and health information are never ranking signals. A match is never consent to an activity.',
              })}
            </p>
          </Panel>
        </>
      )}

      {!essentials && (
        <>
          {/* 4. What matching may read. */}
          <Panel
            title={t('settings.dating.use.title', { defaultValue: 'What matching may use' })}
            icon={SlidersHorizontal}
            description={t('settings.dating.use.description', {
              defaultValue:
                'Private: these answers sort your results but are never shown in match explanations. Shared chemistry needs both people to opt in.',
            })}
          >
            <ul className="flex flex-col">
              {PRIVACY_TOGGLES.map(({ key, icon: Icon }) => (
                <li key={key} className="border-t border-border first:border-t-0">
                  <label className="flex min-h-11 items-center gap-4 py-2 text-sm">
                    <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">{privacyLabels[key]}</span>
                    <Switch
                      checked={settings[key]}
                      onCheckedChange={(value) => change({ [key]: value })}
                      aria-label={privacyLabels[key]}
                    />
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </fieldset>
  );
}

function Panel({
  title,
  icon: Icon,
  description,
  children,
}: {
  title?: string;
  icon?: LucideIcon;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft"
    >
      {title && (
        <div className="flex flex-col gap-1">
          <h3 className="flex items-center gap-2.5 font-sans text-title font-bold">
            {Icon && <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />}
            {title}
          </h3>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

/** One criterion: Any / Prefer / Must, and its options once it matters. */
function Criterion({
  label,
  icon: Icon,
  strength,
  onStrength,
  summary,
  children,
}: {
  label: string;
  icon?: LucideIcon;
  strength: PreferenceStrength;
  onStrength: (value: PreferenceStrength) => void;
  summary: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const strengthLabels: Record<PreferenceStrength, string> = {
    any: t('settings.dating.strength.any', { defaultValue: 'Any' }),
    preferred: t('settings.dating.strength.preferred', { defaultValue: 'Prefer' }),
    required: t('settings.dating.strength.required', { defaultValue: 'Must' }),
  };
  return (
    <div className="flex flex-col gap-4 rounded-element bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-bold">
            {Icon && <Icon size={16} aria-hidden className="shrink-0 text-muted-foreground" />}
            {label}
          </p>
          {strength !== 'any' && summary && (
            <p className="truncate text-13 text-muted-foreground">{summary}</p>
          )}
        </div>
        <div
          role="radiogroup"
          aria-label={`${label}: ${t('settings.dating.importance', { defaultValue: 'importance' })}`}
          className="inline-flex shrink-0 rounded-badge bg-muted p-0.5"
        >
          {STRENGTHS.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={strength === s}
              onClick={() => onStrength(s)}
              className={cn(
                'min-h-8 rounded-badge px-4 text-13 font-bold transition-colors',
                strength === s
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {strengthLabels[s]}
            </button>
          ))}
        </div>
      </div>
      {strength !== 'any' && children}
    </div>
  );
}

function numberOrNull(value: string) {
  return value === '' ? null : Number(value);
}
function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function Choices({
  label,
  icon: Icon,
  hideLabel = false,
  hint,
  options,
  selected,
  onChange,
}: {
  label: string;
  icon?: LucideIcon;
  hideLabel?: boolean;
  hint?: string;
  options: readonly string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const optionLabel = useOptionLabel();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend
        className={cn('mb-2 flex items-center gap-2 text-sm font-bold', hideLabel && 'sr-only')}
      >
        {Icon && <Icon size={16} aria-hidden className="shrink-0 text-muted-foreground" />}
        {label}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((value) => {
          const Icon = CHOICE_ICONS[value];
          return (
            <Button
              type="button"
              key={value}
              size="sm"
              variant={selected.includes(value) ? 'default' : 'outline'}
              aria-pressed={selected.includes(value)}
              onClick={() =>
                onChange(
                  selected.includes(value)
                    ? selected.filter((v) => v !== value)
                    : [...selected, value],
                )
              }
            >
              {Icon && <Icon size={16} aria-hidden="true" />}
              {optionLabel(value)}
            </Button>
          );
        })}
      </div>
      {hint && <p className="text-13 text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}
