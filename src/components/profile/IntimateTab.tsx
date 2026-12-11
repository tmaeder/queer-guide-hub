import { useUnsavedChanges } from '@/lib/unsavedChanges';
import { Suspense, useEffect, useRef, useState } from 'react';
import { CheckSquare, PenLine, Tag, User, type LucideIcon } from '@/components/icons';
import { lazyRetry } from '@/utils/lazyRetry';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import {
  useIntimateKinkTags,
  useMyIntimateProfile,
  useMyIntimateText,
  useOptOutIntimateProfile,
  useSetIntimateText,
  useUpsertIntimateProfile,
} from '@/hooks/useIntimateProfile';
import { FlatFieldGroup } from '@/components/ui/FlatFieldGroup';
import { Skeleton } from '@/components/ui/skeleton';
import { HankyCodePicker } from '@/components/intimate/HankyCodePicker';
import { roleFromHanky } from '@/hooks/useHankySignals';
import { IntimateStepFields, type IntimateDraft } from '@/components/intimate/IntimateStepFields';
import { INTO_TAGS as FALLBACK_INTO } from '@/assets/intimate/options';
import { getGenitalPictogramSet } from '@/assets/intimate/pictograms';
import type { WizardStep } from '@/lib/intimate/types';
import { ageBandFromDob } from '@/lib/intimate/ageBand';

const KinkGridEditor = lazyRetry(() =>
  import('@/components/kinks/KinkGridEditor').then((m) => ({ default: m.KinkGridEditor })),
);

const SECTIONS = [
  'genitalia',
  'genital-pictogram',
  'size',
  'angle',
  'age',
  'safer-sex',
  'text',
] as const satisfies readonly WizardStep[];

/**
 * Anatomy, hanky, kinks, text and visibility: the one editor for the 18+ profile
 * (/settings/dating). Build, height and weight live in Body & about
 * (`BodyProfileEditor`, synced back here). Kinks and hard limits live in the kink
 * grid only; the old `into`/`limits` arrays are no longer edited anywhere.
 */
/** `dateOfBirth`: the profile's, when known. The age band is then derived from it
 *  instead of being asked a second time. */
export function IntimateTab({ dateOfBirth }: { dateOfBirth?: string | null } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { data: me, isLoading } = useMyIntimateProfile();
  const { data: existingText } = useMyIntimateText();
  const { data: kinkTags } = useIntimateKinkTags();
  const upsert = useUpsertIntimateProfile();
  const setText = useSetIntimateText();
  const optOut = useOptOutIntimateProfile();

  const [draft, setDraft] = useState<IntimateDraft>({});

  // Age is set once, as the date of birth. Keep the intimate band in step with
  // it; the ref stops a failed save from retrying on every render.
  const derivedBand = ageBandFromDob(dateOfBirth);
  const syncedBand = useRef<string | null>(null);
  useEffect(() => {
    if (!derivedBand || !me?.consent_18plus_at || me.age_band === derivedBand) return;
    if (syncedBand.current === derivedBand) return;
    syncedBand.current = derivedBand;
    upsert.mutate({ age_band: derivedBand });
  }, [derivedBand, me?.consent_18plus_at, me?.age_band, upsert]);
  const [aboutText, setAboutText] = useState('');
  const [lookingText, setLookingText] = useState('');
  const [textDirty, setTextDirty] = useState(false);

  // Seed the editable copy once per fetched value (render-time adjustment,
  // not an effect: React re-renders immediately with the seeded state).
  const [seededText, setSeededText] = useState<typeof existingText>(undefined);
  if (existingText && existingText !== seededText) {
    setSeededText(existingText);
    setAboutText(existingText.about_intimate ?? '');
    setLookingText(existingText.looking_for ?? '');
  }
  const dirty = Object.keys(draft).length > 0 || textDirty;
  useUnsavedChanges(
    'intimate-profile',
    t('settings.intimate.unsavedLabel', { defaultValue: 'Intimate profile' }),
    dirty,
  );

  if (isLoading) {
    return (
      <div
        className="flex flex-col gap-4 py-4"
        role="status"
        aria-label={t('settings.intimate.loading', { defaultValue: 'Loading intimate profile' })}
      >
        <span className="sr-only">
          {t('settings.intimate.loading', { defaultValue: 'Loading intimate profile' })}
        </span>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-16 w-full rounded-element" />
      </div>
    );
  }

  // No profile, or one started without the 18+ consent: the wizard owns that gate.
  if (!me?.consent_18plus_at) {
    return (
      <FlatFieldGroup noTopBorder>
        <p className="text-sm leading-relaxed text-foreground">
          {t('settings.intimate.intro', {
            defaultValue:
              'Enable an explicit, pictogram-based profile to connect with other opted-in users for travel hookups, local cruising, kink, or a privacy-preserving alternative to photo-based apps.',
          })}
        </p>
        <Button
          onClick={() => navigate('/meet/dating/onboarding')}
          className="self-start rounded-element"
        >
          {t('settings.intimate.enable', { defaultValue: 'Enable intimate profile' })}
        </Button>
      </FlatFieldGroup>
    );
  }

  const visible = !!me.opted_in_at;
  const merged = { ...me, ...draft } as IntimateDraft;
  const hasPictograms = Object.keys(getGenitalPictogramSet(merged.genitalia ?? null)).length > 0;
  const sectionLabels: Record<(typeof SECTIONS)[number], string> = {
    genitalia: t('settings.intimate.sections.genitalia', { defaultValue: 'Genitalia' }),
    'genital-pictogram': t('settings.intimate.sections.anatomy', { defaultValue: 'Anatomy' }),
    size: t('settings.intimate.sections.size', { defaultValue: 'Size' }),
    angle: t('settings.intimate.sections.angle', { defaultValue: 'Angle' }),
    age: t('settings.intimate.sections.age', { defaultValue: 'Your age' }),
    'safer-sex': t('settings.intimate.sections.saferSex', { defaultValue: 'Your safer sex' }),
    text: t('settings.intimate.sections.text', { defaultValue: 'About and looking for' }),
  };
  const sections = SECTIONS.map((step) => ({ step, label: sectionLabels[step] })).filter(
    ({ step }) => {
      if (step === 'size' || step === 'angle') return merged.genitalia === 'penis';
      if (step === 'genital-pictogram') return hasPictograms;
      return true;
    },
  );
  const kinkVocab: readonly string[] = kinkTags?.length
    ? kinkTags.map((t) => t.slug)
    : (FALLBACK_INTO as readonly string[]);
  const busy = upsert.isPending || setText.isPending || optOut.isPending;

  const save = async () => {
    try {
      if (Object.keys(draft).length) await upsert.mutateAsync(draft);
      if (textDirty)
        await setText.mutateAsync({
          aboutIntimate: aboutText.trim() || null,
          lookingFor: lookingText.trim() || null,
        });
      setDraft({});
      setTextDirty(false);
      toast({
        title: t('settings.intimate.toast.saved', { defaultValue: 'Intimate profile saved' }),
      });
    } catch (e) {
      toast({
        title: t('settings.intimate.toast.saveError', { defaultValue: 'Could not save' }),
        description: String(e),
        variant: 'destructive',
      });
    }
  };

  const show = async () => {
    await upsert.mutateAsync({ opted_in_at: new Date().toISOString() });
    toast({
      title: t('settings.intimate.toast.shown', {
        defaultValue: 'Intimate profile visible to opted-in users.',
      }),
    });
  };

  const hide = async () => {
    await optOut.mutateAsync({});
    toast({
      title: t('settings.intimate.toast.hidden', {
        defaultValue: 'Intimate profile hidden. Your data is preserved.',
      }),
    });
  };

  const remove = async () => {
    if (
      !window.confirm(
        t('settings.intimate.confirmDelete', {
          defaultValue: 'Permanently delete your intimate profile? This cannot be undone.',
        }),
      )
    )
      return;
    await optOut.mutateAsync({ hardDelete: true });
    setDraft({});
    toast({
      title: t('settings.intimate.toast.deleted', { defaultValue: 'Intimate profile deleted.' }),
    });
  };

  const field = ({ step, label }: { step: WizardStep; label: string }) =>
    step === 'age' && derivedBand ? (
      <section key={step} aria-label={label} className="flex flex-col gap-1">
        <h4 className="text-sm font-medium">{label}</h4>
        <p className="text-sm">
          <span className="font-bold">{derivedBand}</span>{' '}
          <span className="text-muted-foreground">
            {t('settings.intimate.ageFromDob', {
              defaultValue: 'from your date of birth in Profile.',
            })}
          </span>
        </p>
      </section>
    ) : (
      <section key={step} aria-label={label} className="flex flex-col gap-2">
        {step !== 'text' && <h4 className="text-sm font-medium">{label}</h4>}
        <IntimateStepFields
          step={step}
          merged={merged}
          update={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          kinkVocab={kinkVocab}
          aboutText={aboutText}
          setAboutText={(v) => {
            setAboutText(v);
            setTextDirty(true);
          }}
          lookingText={lookingText}
          setLookingText={(v) => {
            setLookingText(v);
            setTextDirty(true);
          }}
        />
        {step === 'age' && (
          <p className="text-xs text-muted-foreground">
            {t('settings.intimate.ageHint', {
              defaultValue: 'Add your date of birth in Profile and this fills itself in.',
            })}
          </p>
        )}
      </section>
    );
  const group = (
    title: string,
    icon: LucideIcon,
    description: string,
    steps: readonly WizardStep[],
  ) => {
    const inGroup = sections.filter((x) => steps.includes(x.step));
    if (!inGroup.length) return null;
    return (
      <Card>
        <CardHeader>
          <CardTitle icon={icon}>{title}</CardTitle>
          <p className="text-sm text-muted-foreground">{description}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">{inGroup.map(field)}</CardContent>
      </Card>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {group(
        t('settings.intimate.you.title', { defaultValue: 'You' }),
        User,
        t('settings.intimate.you.description', {
          defaultValue: 'What you are, as shown to other opted-in members.',
        }),
        ['genitalia', 'genital-pictogram', 'size', 'angle', 'age', 'safer-sex'],
      )}

      <Card>
        <CardHeader>
          <CardTitle icon={Tag}>
            {t('settings.intimate.hanky.title', { defaultValue: 'Your hanky code' })}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t('settings.intimate.hanky.description', {
              defaultValue:
                'Your pockets set your role: left is top, right is bottom, both is vers. To show your pocket on your avatar, turn on Decorate my avatar under Privacy.',
            })}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <section aria-label={t('settings.intimate.hanky.label', { defaultValue: 'Hanky code' })}>
            <HankyCodePicker
              onWornChange={(signals) => upsert.mutate({ role: roleFromHanky(signals) })}
            />
          </section>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle icon={PenLine}>
            {t('settings.intimate.words.title', { defaultValue: 'In your own words' })}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t('settings.intimate.words.description', {
              defaultValue: 'Who you want to meet is set under Who I want to meet above.',
            })}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {sections.filter((x) => x.step === 'text').map(field)}
        </CardContent>
      </Card>

      {visible && (
        <Card>
          <CardHeader>
            <CardTitle icon={CheckSquare}>
              {t('settings.intimate.kinks.title', { defaultValue: 'Interests & boundaries' })}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {t('settings.intimate.kinks.description', {
                defaultValue:
                  "Private by default. Your no's and hard limits are never shown to anyone.",
              })}
            </p>
          </CardHeader>
          <CardContent>
            <section
              aria-label={t('settings.intimate.kinks.title', {
                defaultValue: 'Interests & boundaries',
              })}
            >
              <Suspense fallback={<div className="h-40 rounded-element bg-muted" />}>
                <KinkGridEditor />
              </Suspense>
            </section>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save} disabled={!dirty || busy} className="rounded-element">
          {upsert.isPending || setText.isPending
            ? t('settings.intimate.saving', { defaultValue: 'Saving…' })
            : t('common.save', 'Save')}
        </Button>
        <Button
          variant="ghost"
          onClick={visible ? hide : show}
          disabled={busy}
          className="rounded-element"
        >
          {visible
            ? t('settings.intimate.hide', { defaultValue: 'Hide (keep data)' })
            : t('settings.intimate.show', { defaultValue: 'Show profile' })}
        </Button>
        <Button
          variant="ghost"
          onClick={remove}
          disabled={busy}
          className="ml-auto rounded-element text-destructive"
        >
          {t('common.delete', 'Delete')}
        </Button>
      </div>
    </div>
  );
}
