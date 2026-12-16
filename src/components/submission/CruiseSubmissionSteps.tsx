import { useMemo, useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Plus,
  Send,
  Trash2,
  Waves,
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CityCountryAutocomplete,
  type GeoSelection,
} from '@/components/trips/create/CityCountryAutocomplete';
import { useOrganizationSearch } from '@/hooks/useCruiseAdmin';
import { useSubmitCruise } from '@/hooks/useCruiseSubmission';
import { CRUISE_CROWDS, CRUISE_REGIONS, CRUISE_SAILING_TYPES } from '@/lib/cruise';
import {
  CRUISE_BOOKING_STATUSES,
  CRUISE_PORT_STATUSES,
  CRUISE_PRICE_INCLUDES,
  CRUISE_STEPS,
  EMPTY_CRUISE_SUBMISSION,
  addDays,
  blankCruisePort,
  cruiseNights,
  validateCruiseStep,
  type CruiseBasics,
  type CruiseErrors,
  type CruiseStep,
  type CruiseSubmissionDraft,
  type CruiseSubmissionPort,
} from '@/lib/cruiseSubmission';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'AUD', 'CAD'] as const;

interface Props {
  basics: CruiseBasics;
  userId: string;
  /** Prefill, e.g. the current state of a cruise an operator asks to change. */
  initialDraft?: CruiseSubmissionDraft;
  /** The organiser is fixed (an operator changing its own cruise). */
  lockOrganizer?: boolean;
  /**
   * Replaces the default store (a community submission). Used by the operator
   * change request, which goes through request_cruise_change.
   */
  onSubmitDraft?: (draft: CruiseSubmissionDraft) => Promise<void>;
  /** Back from the first cruise step returns to the shared Basics step. */
  onBackToBasics: () => void;
  onSubmitted: () => void;
}

/**
 * The cruise part of the "add event" form. Rendered by SubmitForm in place of
 * the generic When & Where / Details steps once the event type is Cruise; the
 * Basics step (title, description, type) stays shared with every event.
 */
export function CruiseSubmissionSteps({
  basics,
  userId,
  initialDraft,
  lockOrganizer = false,
  onSubmitDraft,
  onBackToBasics,
  onSubmitted,
}: Props) {
  const { t } = useTranslation();
  const [stepIndex, setStepIndex] = useState(0);
  const [draft, setDraft] = useState<CruiseSubmissionDraft>(
    initialDraft ?? EMPTY_CRUISE_SUBMISSION,
  );
  const [errors, setErrors] = useState<CruiseErrors>({});
  const defaultSubmit = useSubmitCruise();
  const customSubmit = useMutation({
    mutationFn: (d: CruiseSubmissionDraft) =>
      onSubmitDraft ? onSubmitDraft(d) : Promise.resolve(),
  });
  const submitCruise = onSubmitDraft ? customSubmit : defaultSubmit;
  const step: CruiseStep = CRUISE_STEPS[stepIndex];
  const isLast = stepIndex === CRUISE_STEPS.length - 1;

  const patch = (p: Partial<CruiseSubmissionDraft>) => setDraft((d) => ({ ...d, ...p }));
  const errorText = (id: string) =>
    errors[id] ? t(`contributeForm.cruise.errors.${errors[id]}`) : undefined;

  const focus = (id: string) =>
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });

  const check = (s: CruiseStep) => {
    const e = validateCruiseStep(s, draft);
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) focus(first);
    return !first;
  };

  const next = () => {
    if (!check(step)) return;
    // Seed the itinerary with the departure port when the route step opens empty.
    if (step === 'cruise-sailing' && draft.ports.length === 0)
      patch({ ports: [blankCruisePort(false, 1, draft.start_date)] });
    setStepIndex((i) => i + 1);
  };

  const back = () => {
    setErrors({});
    if (stepIndex === 0) onBackToBasics();
    else setStepIndex((i) => i - 1);
  };

  const submit = () => {
    for (let i = 0; i < CRUISE_STEPS.length; i++) {
      const e = validateCruiseStep(CRUISE_STEPS[i], draft);
      if (Object.keys(e).length > 0) {
        setStepIndex(i);
        setErrors(e);
        focus(Object.keys(e)[0]);
        return;
      }
    }
    if (onSubmitDraft) customSubmit.mutate(draft, { onSuccess: onSubmitted });
    else defaultSubmit.mutate({ userId, basics, draft }, { onSuccess: onSubmitted });
  };

  const stepLabels = [
    t('contributeForm.steps.basics', 'Basics'),
    ...CRUISE_STEPS.map((s) => t(`contributeForm.steps.${s}`)),
  ];

  const errorList = Object.keys(errors);

  return (
    <>
      <ol
        className="mb-6 flex flex-wrap items-center gap-2"
        aria-label={t('contributeForm.cruise.progress')}
      >
        {stepLabels.map((label, i) => {
          const current = i === stepIndex + 1;
          const done = i < stepIndex + 1;
          return (
            <li
              key={label}
              aria-current={current ? 'step' : undefined}
              className={`flex items-center gap-2 text-xs ${current ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                  current
                    ? 'bg-foreground text-background'
                    : done
                      ? 'bg-accent text-foreground'
                      : 'bg-muted text-muted-foreground'
                }`}
              >
                {done ? '✓' : i + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardContent>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (isLast) submit();
              else next();
            }}
          >
            <p className="mb-4 text-sm font-semibold text-foreground">
              {t('contributeForm.step', 'Step {{step}}: {{label}}', {
                step: stepIndex + 2,
                label: stepLabels[stepIndex + 1],
              })}
            </p>

            {errorList.length > 0 && (
              <div role="alert" className="mb-4 rounded-container bg-destructive/10 p-4">
                <p className="mb-1 text-sm font-semibold text-destructive">
                  {t('contributeForm.fixErrors', 'Please fix the following to continue:')}
                </p>
                <ul className="m-0 pl-4">
                  {errorList.map((id) => (
                    <li key={id}>
                      <a
                        href={`#${id}`}
                        className="text-destructive underline"
                        onClick={(ev) => {
                          ev.preventDefault();
                          focus(id);
                        }}
                      >
                        {errorText(id)}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {step === 'cruise-sailing' && (
              <SailingStep
                draft={draft}
                patch={patch}
                errorText={errorText}
                lockOrganizer={lockOrganizer}
              />
            )}
            {step === 'cruise-route' && (
              <RouteStep draft={draft} patch={patch} errorText={errorText} />
            )}
            {step === 'cruise-booking' && (
              <BookingStep draft={draft} patch={patch} errorText={errorText} />
            )}
            {step === 'cruise-contact' && (
              <ContactStep draft={draft} patch={patch} errorText={errorText} />
            )}

            {submitCruise.error && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {t('contributeForm.cruise.submitFailed', {
                  message: submitCruise.error.message,
                })}
              </p>
            )}

            <div className="mt-6 flex justify-between gap-4">
              <Button
                type="button"
                variant="outline"
                onClick={back}
                className="flex items-center gap-1.5"
              >
                <ArrowLeft className="h-4 w-4" />
                {t('contribute.common.back', 'Back')}
              </Button>
              <Button
                type="submit"
                disabled={submitCruise.isPending}
                className="flex items-center gap-1.5"
              >
                {submitCruise.isPending ? (
                  t('contribute.common.submitting', 'Submitting…')
                ) : isLast ? (
                  <>
                    {t('contribute.common.submit', 'Submit')} <Send className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    {t('contributeForm.next', 'Next')} <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  );
}

// ── Shared bits ─────────────────────────────────────────────────

interface StepProps {
  draft: CruiseSubmissionDraft;
  patch: (p: Partial<CruiseSubmissionDraft>) => void;
  errorText: (id: string) => string | undefined;
  lockOrganizer?: boolean;
}

function Field({
  id,
  label,
  error,
  hint,
  required,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        {label}
        {required && <span aria-hidden> *</span>}
      </Label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-13 text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-13 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const describedBy = (id: string, error?: string, hint?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

function Choice({
  id,
  value,
  options,
  label,
  onChange,
  error,
  required,
}: {
  id: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  label: string;
  onChange: (v: string) => void;
  error?: string;
  required?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Field id={id} label={label} error={error} required={required}>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id} aria-invalid={!!error} aria-describedby={describedBy(id, error)}>
          <SelectValue placeholder={t('contributeForm.cruise.choose')} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

// ── Step: sailing ───────────────────────────────────────────────

function OrganizerField({ draft, patch, errorText, lockOrganizer }: StepProps) {
  const { t } = useTranslation();
  const [term, setTerm] = useState('');
  const { data: hits = [] } = useOrganizationSearch(term);
  const error = errorText('cruise-organizer');

  if (draft.organizer_id) {
    return (
      <Field id="cruise-organizer" label={t('contributeForm.cruise.organizer')} required>
        <div className="flex items-center gap-2">
          <span id="cruise-organizer" tabIndex={-1} className="text-15">
            {draft.organizer_name}
          </span>
          {!lockOrganizer && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => patch({ organizer_id: null, organizer_name: '' })}
            >
              {t('contributeForm.cruise.change')}
            </Button>
          )}
        </div>
      </Field>
    );
  }
  return (
    <Field
      id="cruise-organizer"
      label={t('contributeForm.cruise.organizer')}
      error={error}
      hint={t('contributeForm.cruise.organizerHint')}
      required
    >
      <Input
        id="cruise-organizer"
        value={draft.organizer_name}
        aria-invalid={!!error}
        aria-describedby={describedBy('cruise-organizer', error, 'hint')}
        autoComplete="organization"
        onChange={(e) => {
          patch({ organizer_name: e.target.value });
          setTerm(e.target.value);
        }}
      />
      {hits.length > 0 && term.trim().length >= 2 && (
        <ul
          className="rounded-element border border-border-hairline"
          aria-label={t('contributeForm.cruise.organizerMatches')}
        >
          {hits.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="w-full px-4 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  patch({ organizer_id: o.id, organizer_name: o.name });
                  setTerm('');
                }}
              >
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}

function SailingStep({ draft, patch, errorText, lockOrganizer }: StepProps) {
  const { t } = useTranslation();
  const nights = cruiseNights(draft.start_date, draft.end_date);
  const opt = (group: string, values: readonly string[]) =>
    values.map((v) => ({ value: v, label: t(`events.cruise.${group}.${v}`) }));

  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      <OrganizerField
        draft={draft}
        patch={patch}
        errorText={errorText}
        lockOrganizer={lockOrganizer}
      />
      {!draft.organizer_id && (
        <Field
          id="cruise-organizer-website"
          label={t('contributeForm.cruise.organizerWebsite')}
          error={errorText('cruise-organizer-website')}
        >
          <Input
            id="cruise-organizer-website"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={draft.organizer_website}
            onChange={(e) => patch({ organizer_website: e.target.value })}
          />
        </Field>
      )}
      <Field
        id="cruise-ship"
        label={t('contributeForm.cruise.ship')}
        error={errorText('cruise-ship')}
        required
      >
        <Input
          id="cruise-ship"
          value={draft.ship_name}
          aria-invalid={!!errorText('cruise-ship')}
          onChange={(e) => patch({ ship_name: e.target.value })}
        />
      </Field>
      <Field id="cruise-line" label={t('contributeForm.cruise.cruiseLine')}>
        <Input
          id="cruise-line"
          value={draft.cruise_line}
          onChange={(e) => patch({ cruise_line: e.target.value })}
        />
      </Field>
      <Choice
        id="cruise-sailing-type"
        label={t('contributeForm.cruise.sailingType')}
        value={draft.sailing_type}
        options={opt('sailingType', CRUISE_SAILING_TYPES)}
        onChange={(v) => patch({ sailing_type: v as CruiseSubmissionDraft['sailing_type'] })}
        error={errorText('cruise-sailing-type')}
        required
      />
      <Choice
        id="cruise-crowd"
        label={t('contributeForm.cruise.crowd')}
        value={draft.crowd}
        options={opt('crowd', CRUISE_CROWDS)}
        onChange={(v) => patch({ crowd: v as CruiseSubmissionDraft['crowd'] })}
        error={errorText('cruise-crowd')}
        required
      />
      <Choice
        id="cruise-region"
        label={t('contributeForm.cruise.region')}
        value={draft.region}
        options={opt('region', CRUISE_REGIONS)}
        onChange={(v) => patch({ region: v as CruiseSubmissionDraft['region'] })}
        error={errorText('cruise-region')}
        required
      />
      <div />
      <Field
        id="cruise-start"
        label={t('contributeForm.cruise.startDate')}
        error={errorText('cruise-start')}
        required
      >
        <Input
          id="cruise-start"
          type="date"
          value={draft.start_date}
          aria-invalid={!!errorText('cruise-start')}
          onChange={(e) => patch({ start_date: e.target.value })}
        />
      </Field>
      <Field
        id="cruise-end"
        label={t('contributeForm.cruise.endDate')}
        error={errorText('cruise-end')}
        hint={
          nights !== null ? t('contributeForm.cruise.nightsCount', { count: nights }) : undefined
        }
        required
      >
        <Input
          id="cruise-end"
          type="date"
          min={draft.start_date || undefined}
          value={draft.end_date}
          aria-invalid={!!errorText('cruise-end')}
          aria-describedby={describedBy(
            'cruise-end',
            errorText('cruise-end'),
            nights !== null ? 'hint' : undefined,
          )}
          onChange={(e) => patch({ end_date: e.target.value })}
        />
      </Field>
    </div>
  );
}

// ── Step: route ─────────────────────────────────────────────────

const toGeo = (p: CruiseSubmissionPort): GeoSelection | null =>
  p.city_id
    ? {
        cityId: p.city_id,
        cityName: p.city_name,
        countryId: '',
        countryName: p.country_name,
        countryCode: null,
        timezone: null,
      }
    : null;

function RouteStep({ draft, patch, errorText }: StepProps) {
  const { t } = useTranslation();
  const ports = draft.ports;
  const setPorts = (next: CruiseSubmissionPort[]) => patch({ ports: next });
  const patchPort = (key: string, p: Partial<CruiseSubmissionPort>) =>
    setPorts(ports.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= ports.length) return;
    const next = [...ports];
    [next[i], next[j]] = [next[j], next[i]];
    setPorts(next);
  };
  const add = (sea: boolean) => {
    const last = Number(ports[ports.length - 1]?.day_number);
    const day = Number.isFinite(last) && last > 0 ? last + 1 : ports.length + 1;
    setPorts([...ports, blankCruisePort(sea, day, addDays(draft.start_date, day - 1))]);
  };
  const portsError = errorText('cruise-ports');

  return (
    <section aria-labelledby="cruise-route-heading" className="flex flex-col gap-4">
      <h5 id="cruise-route-heading" className="text-15 font-bold">
        {t('contributeForm.cruise.itinerary')}
      </h5>
      <p className="text-13 text-muted-foreground">{t('contributeForm.cruise.itineraryHint')}</p>
      {portsError && (
        <p id="cruise-ports" tabIndex={-1} className="text-13 text-destructive">
          {portsError}
        </p>
      )}
      <ol className="flex flex-col gap-4">
        {ports.map((p, i) => {
          const id = `cruise-port-${p.key}`;
          return (
            <li
              key={p.key}
              className="flex flex-col gap-4 rounded-element border border-border-hairline p-4"
              data-testid="cruise-submit-port"
            >
              <div className="flex flex-wrap items-end gap-4">
                <Field
                  id={`${id}-day`}
                  label={t('contributeForm.cruise.day')}
                  error={errorText(`${id}-day`)}
                >
                  <Input
                    id={`${id}-day`}
                    className="w-20"
                    inputMode="numeric"
                    value={p.day_number}
                    onChange={(e) => patchPort(p.key, { day_number: e.target.value })}
                  />
                </Field>
                <Field
                  id={`${id}-date`}
                  label={t('contributeForm.cruise.date')}
                  error={errorText(`${id}-date`)}
                >
                  <Input
                    id={`${id}-date`}
                    type="date"
                    min={draft.start_date || undefined}
                    max={draft.end_date || undefined}
                    value={p.port_date}
                    onChange={(e) => patchPort(p.key, { port_date: e.target.value })}
                  />
                </Field>
                <div className="inline-flex min-h-10 items-center gap-2 text-sm">
                  <Checkbox
                    id={`${id}-sea`}
                    checked={p.is_sea_day}
                    onCheckedChange={(v) => patchPort(p.key, { is_sea_day: !!v })}
                  />
                  <Label htmlFor={`${id}-sea`}>{t('contributeForm.cruise.seaDay')}</Label>
                </div>
                <div className="ml-auto flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('contributeForm.cruise.moveUp', { n: i + 1 })}
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('contributeForm.cruise.moveDown', { n: i + 1 })}
                    onClick={() => move(i, 1)}
                    disabled={i === ports.length - 1}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('contributeForm.cruise.removeRow', { n: i + 1 })}
                    onClick={() => setPorts(ports.filter((x) => x.key !== p.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {!p.is_sea_day && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <div className="md:col-span-2">
                    {p.unresolved ? (
                      <Field
                        id={`${id}-city`}
                        label={t('contributeForm.cruise.portCity')}
                        error={errorText(`${id}-city`)}
                        hint={t('contributeForm.cruise.portUnknownHint')}
                      >
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Input
                            id={`${id}-city`}
                            value={p.city_name}
                            placeholder={t('contributeForm.cruise.portCityName')}
                            onChange={(e) => patchPort(p.key, { city_name: e.target.value })}
                          />
                          <Input
                            id={`${id}-country`}
                            aria-label={t('contributeForm.cruise.portCountry')}
                            value={p.country_name}
                            placeholder={t('contributeForm.cruise.portCountry')}
                            onChange={(e) => patchPort(p.key, { country_name: e.target.value })}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="self-start"
                          onClick={() =>
                            patchPort(p.key, { unresolved: false, city_name: '', country_name: '' })
                          }
                        >
                          {t('contributeForm.cruise.portSearchAgain')}
                        </Button>
                      </Field>
                    ) : (
                      <>
                        <CityCountryAutocomplete
                          id={`${id}-city`}
                          label={t('contributeForm.cruise.portCity')}
                          value={toGeo(p)}
                          onChange={(g) =>
                            patchPort(p.key, {
                              city_id: g?.cityId ?? null,
                              city_name: g?.cityName ?? '',
                              country_name: g?.countryName ?? '',
                            })
                          }
                          onFallbackRequested={(q) =>
                            patchPort(p.key, {
                              unresolved: true,
                              city_id: null,
                              city_name: q,
                              country_name: '',
                            })
                          }
                        />
                        {errorText(`${id}-city`) && (
                          <p className="mt-1 text-13 text-destructive">{errorText(`${id}-city`)}</p>
                        )}
                      </>
                    )}
                  </div>
                  <Field
                    id={`${id}-arrive`}
                    label={t('contributeForm.cruise.arrives')}
                    error={errorText(`${id}-arrive`)}
                  >
                    <Input
                      id={`${id}-arrive`}
                      type="time"
                      value={p.arrive_time}
                      onChange={(e) => patchPort(p.key, { arrive_time: e.target.value })}
                    />
                  </Field>
                  <Field
                    id={`${id}-depart`}
                    label={t('contributeForm.cruise.departs')}
                    error={errorText(`${id}-depart`)}
                  >
                    <Input
                      id={`${id}-depart`}
                      type="time"
                      value={p.depart_time}
                      onChange={(e) => patchPort(p.key, { depart_time: e.target.value })}
                    />
                  </Field>
                  <div className="inline-flex items-center gap-2 text-sm">
                    <Checkbox
                      id={`${id}-overnight`}
                      checked={p.is_overnight}
                      onCheckedChange={(v) => patchPort(p.key, { is_overnight: !!v })}
                    />
                    <Label htmlFor={`${id}-overnight`}>
                      {t('contributeForm.cruise.overnight')}
                    </Label>
                  </div>
                  <Choice
                    id={`${id}-status`}
                    label={t('contributeForm.cruise.portStatus')}
                    value={p.status}
                    options={CRUISE_PORT_STATUSES.map((s) => ({
                      value: s,
                      label: t(`contributeForm.cruise.portStatuses.${s}`),
                    }))}
                    onChange={(v) =>
                      patchPort(p.key, { status: v as CruiseSubmissionPort['status'] })
                    }
                  />
                  <div className="md:col-span-2">
                    <Field
                      id={`${id}-note`}
                      label={t('contributeForm.cruise.portNote')}
                      error={errorText(`${id}-note`)}
                    >
                      <Input
                        id={`${id}-note`}
                        maxLength={500}
                        value={p.note}
                        onChange={(e) => patchPort(p.key, { note: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => add(false)}>
          <Plus className="h-4 w-4" aria-hidden /> {t('contributeForm.cruise.addPort')}
        </Button>
        <Button type="button" variant="outline" onClick={() => add(true)}>
          <Waves className="h-4 w-4" aria-hidden /> {t('contributeForm.cruise.addSeaDay')}
        </Button>
      </div>
    </section>
  );
}

// ── Step: price and booking ─────────────────────────────────────

function BookingStep({ draft, patch, errorText }: StepProps) {
  const { t } = useTranslation();
  const statusOptions = useMemo(
    () => CRUISE_BOOKING_STATUSES.map((s) => ({ value: s, label: t(`events.cruise.status.${s}`) })),
    [t],
  );
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      <Field
        id="cruise-ticket-url"
        label={t('contributeForm.cruise.ticketUrl')}
        error={errorText('cruise-ticket-url')}
        required
      >
        <Input
          id="cruise-ticket-url"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={draft.ticket_url}
          aria-invalid={!!errorText('cruise-ticket-url')}
          onChange={(e) => patch({ ticket_url: e.target.value })}
        />
      </Field>
      <Choice
        id="cruise-booking-status"
        label={t('contributeForm.cruise.bookingStatus')}
        value={draft.booking_status}
        options={statusOptions}
        onChange={(v) => patch({ booking_status: v as CruiseSubmissionDraft['booking_status'] })}
        error={errorText('cruise-booking-status')}
        required
      />
      <Field
        id="cruise-price"
        label={t('contributeForm.cruise.priceFrom')}
        error={errorText('cruise-price')}
        hint={t('contributeForm.cruise.priceHint')}
      >
        <Input
          id="cruise-price"
          inputMode="decimal"
          value={draft.price_min}
          onChange={(e) => patch({ price_min: e.target.value.replace(',', '.') })}
        />
      </Field>
      <Choice
        id="cruise-currency"
        label={t('contributeForm.cruise.currency')}
        value={draft.currency}
        options={CURRENCIES.map((c) => ({ value: c, label: c }))}
        onChange={(v) => patch({ currency: v })}
        error={errorText('cruise-currency')}
      />
      <fieldset className="sm:col-span-2 flex flex-wrap gap-4">
        <legend className="mb-1 text-sm font-medium">
          {t('contributeForm.cruise.priceIncludes')}
        </legend>
        {CRUISE_PRICE_INCLUDES.map((inc) => (
          <label key={inc} className="inline-flex items-center gap-2 text-sm">
            <Checkbox
              checked={draft.price_includes.includes(inc)}
              onCheckedChange={(v) =>
                patch({
                  price_includes: v
                    ? [...draft.price_includes, inc]
                    : draft.price_includes.filter((x) => x !== inc),
                })
              }
            />
            {t(`contributeForm.cruise.includes.${inc}`)}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

// ── Step: contact ───────────────────────────────────────────────

function ContactStep({ draft, patch, errorText }: StepProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-6">
      <div className="inline-flex items-center gap-2 text-sm">
        <Checkbox
          id="cruise-works-for-operator"
          checked={draft.works_for_operator}
          onCheckedChange={(v) => patch({ works_for_operator: !!v })}
        />
        <Label htmlFor="cruise-works-for-operator">
          {t('contributeForm.cruise.worksForOperator')}
        </Label>
      </div>
      <Field
        id="cruise-contact-email"
        label={t('contributeForm.cruise.contactEmail')}
        error={errorText('cruise-contact-email')}
        hint={t('contributeForm.cruise.contactEmailHint')}
        required={draft.works_for_operator}
      >
        <Input
          id="cruise-contact-email"
          type="email"
          autoComplete="email"
          value={draft.contact_email}
          aria-invalid={!!errorText('cruise-contact-email')}
          onChange={(e) => patch({ contact_email: e.target.value })}
        />
      </Field>
      <p className="text-13 text-muted-foreground">{t('contributeForm.cruise.reviewNote')}</p>
    </div>
  );
}
