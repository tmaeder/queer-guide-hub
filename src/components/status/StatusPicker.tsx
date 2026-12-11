import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { X } from '@/components/icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { EmojiPicker } from '@/components/messaging/EmojiPicker';
import {
  AVAILABILITY_TAGS,
  AVAILABILITY_TAG_LABELS,
  useStatus,
  type StatusUpdate,
  type TravelMode,
  type AvailabilityTag,
  type UserStatus,
} from '@/hooks/useStatus';
import { DEFAULT_PRESENCE_VISIBILITY, type PresenceVisibility } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { resolveDuration, type Duration } from '@/lib/statusDuration';

interface StatusPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Choice = { value: Duration; key: string; label: string };

const EXPIRY_CHOICES: Choice[] = [
  { value: '1h', key: 'oneHour', label: '1 hour' },
  { value: '4h', key: 'fourHours', label: '4 hours' },
  { value: 'day', key: 'today', label: 'Today' },
  { value: 'never', key: 'dontClear', label: "Don't clear" },
];

const DND_CHOICES: Choice[] = [
  { value: '1h', key: 'oneHour', label: '1 hour' },
  { value: '4h', key: 'fourHours', label: '4 hours' },
  { value: 'tomorrow', key: 'untilTomorrow', label: 'Until tomorrow' },
];

/** Who can see the status. Order = most private first. */
/** label/hint are English defaults; the translation keys are status.picker.audience.<key>.* */
const AUDIENCES: { key: keyof PresenceVisibility; label: string; hint?: string }[] = [
  { key: 'to_friends', label: 'Friends', hint: 'While you are online' },
  { key: 'in_groups', label: 'People in my groups' },
  { key: 'in_directory', label: 'My profile and the member directory' },
  { key: 'in_discovery', label: 'Meet people', hint: 'Only if you use it' },
  { key: 'global_dot', label: 'Online dot on my avatar', hint: 'Seen by every signed-in member' },
];

function isFuture(iso: string | null | undefined): iso is string {
  return Boolean(iso) && new Date(iso as string).getTime() > Date.now();
}

function formatUntil(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

interface FormState {
  emoji: string;
  text: string;
  expiry: Duration;
  tags: Set<string>;
  dnd: Duration;
  travelling: boolean;
  travel: TravelMode;
  visibility: PresenceVisibility;
}

function toForm(s: UserStatus | null): FormState {
  const hasTravel = Boolean(s?.travel?.city_name || s?.travel?.city_id);
  return {
    emoji: s?.emoji ?? '',
    text: s?.text ?? '',
    expiry: isFuture(s?.expiresAt) ? 'keep' : 'never',
    tags: new Set(s?.tags ?? []),
    dnd: isFuture(s?.dndUntil) ? 'keep' : 'off',
    travelling: hasTravel,
    travel: s?.travel ?? {},
    visibility: { ...DEFAULT_PRESENCE_VISIBILITY, ...(s?.visibility ?? {}) },
  };
}

/** Single-choice chip row (radio semantics; ToggleChip is multi-select). */
function ChoiceChips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Choice[];
  value: Duration;
  onChange: (v: Duration) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex min-h-8 items-center rounded-badge px-2.5 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === o.value
              ? 'bg-foreground text-background'
              : 'bg-muted text-foreground hover:bg-surface-container-high',
          )}
        >
          {t(`status.picker.duration.${o.key}`, { defaultValue: o.label })}
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-bold">{title}</h3>
      {children}
    </section>
  );
}

function SwitchRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-4">
      <Label htmlFor={id} className="flex flex-col gap-0.5 text-sm font-normal">
        <span>{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export function StatusPicker({ open, onOpenChange }: StatusPickerProps) {
  const { t: tr } = useTranslation();
  const { status, setStatus } = useStatus();
  const [form, setForm] = useState<FormState>(toForm(status));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setForm(toForm(status));
    setError(null);
  }, [open, status]);

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const toggleTag = (t: AvailabilityTag) =>
    setForm((f) => {
      const tags = new Set(f.tags);
      if (tags.has(t)) tags.delete(t);
      else tags.add(t);
      return { ...f, tags };
    });

  const hasMessage = Boolean(form.emoji.trim() || form.text.trim());
  const hasSavedStatus = Boolean(
    status?.emoji ||
    status?.text ||
    status?.tags.length ||
    isFuture(status?.dndUntil) ||
    status?.travel?.city_name,
  );
  const audienceCount = useMemo(
    () => AUDIENCES.filter((a) => form.visibility[a.key]).length,
    [form.visibility],
  );

  const run = async (patch: StatusUpdate) => {
    setSaving(true);
    setError(null);
    const res = await setStatus(patch);
    setSaving(false);
    if (res.error)
      setError(
        tr('status.picker.saveFailed', { defaultValue: 'Could not save your status. Try again.' }),
      );
    else onOpenChange(false);
  };

  const onSave = () => {
    const city = form.travel.city_name?.trim();
    void run({
      emoji: form.emoji.trim() || null,
      text: form.text.trim() || null,
      expiresAt: hasMessage ? resolveDuration(form.expiry, status?.expiresAt ?? null) : null,
      tags: Array.from(form.tags),
      dndUntil: resolveDuration(form.dnd, status?.dndUntil ?? null),
      travel: form.travelling && city ? { ...form.travel, city_name: city } : null,
      visibility: form.visibility,
    });
  };

  const onClear = () =>
    void run({
      emoji: null,
      text: null,
      expiresAt: null,
      tags: [],
      dndUntil: null,
      travel: null,
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="px-6 pb-4 pt-6 pr-12 text-left">
          <DialogTitle>
            {tr('status.picker.title', { defaultValue: 'Set your status' })}
          </DialogTitle>
          <DialogDescription>
            {tr('status.picker.description', {
              defaultValue: 'Only you see it until you choose who can, below.',
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6">
          {/* 1 — the status itself */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <EmojiPicker
                side="bottom"
                align="start"
                onSelect={(emoji) => update({ emoji })}
                trigger={
                  <button
                    type="button"
                    aria-label={
                      form.emoji
                        ? tr('status.picker.changeEmoji', {
                            emoji: form.emoji,
                            defaultValue: `Emoji: ${form.emoji}. Change`,
                          })
                        : tr('status.picker.pickEmoji', { defaultValue: 'Pick an emoji' })
                    }
                    className="flex size-11 shrink-0 items-center justify-center rounded-element border border-input bg-background text-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {form.emoji || <span aria-hidden>🙂</span>}
                  </button>
                }
              />
              <div className="relative flex-1">
                <Input
                  aria-label={tr('status.picker.text', { defaultValue: 'Status text' })}
                  value={form.text}
                  onChange={(e) => update({ text: e.target.value.slice(0, 60) })}
                  maxLength={60}
                  placeholder={tr('status.picker.textPlaceholder', {
                    defaultValue: 'What are you up to?',
                  })}
                  className={cn(hasMessage && 'pr-10')}
                />
                {hasMessage && (
                  <button
                    type="button"
                    aria-label={tr('status.picker.removeText', {
                      defaultValue: 'Remove status text and emoji',
                    })}
                    onClick={() => update({ emoji: '', text: '' })}
                    className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            {hasMessage && (
              <div className="flex flex-wrap items-center gap-2 ">
                <span className="text-xs text-muted-foreground">
                  {tr('status.picker.clearAfter', { defaultValue: 'Clear after' })}
                </span>
                <ChoiceChips
                  label={tr('status.picker.clearAfterLabel', {
                    defaultValue: 'Clear status after',
                  })}
                  options={EXPIRY_CHOICES}
                  value={form.expiry}
                  onChange={(expiry) => update({ expiry })}
                />
                {form.expiry === 'keep' && status?.expiresAt && (
                  <span className="text-xs text-muted-foreground">
                    {tr('status.picker.clearsAt', {
                      time: formatUntil(status.expiresAt),
                      defaultValue: `Clears ${formatUntil(status.expiresAt)}`,
                    })}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* 2 — what you're open to */}
          <Section title={tr('status.picker.openTo', { defaultValue: 'Open to' })}>
            <div className="flex flex-wrap gap-2">
              {AVAILABILITY_TAGS.map((t) => (
                <ToggleChip key={t} pressed={form.tags.has(t)} onPressedChange={() => toggleTag(t)}>
                  {tr(`status.availability.${t}`, { defaultValue: AVAILABILITY_TAG_LABELS[t] })}
                </ToggleChip>
              ))}
            </div>
          </Section>

          {/* 3 — who sees it */}
          <Section title={tr('status.picker.whoCanSee', { defaultValue: 'Who can see this' })}>
            <p className="text-xs text-muted-foreground">
              {audienceCount === 0
                ? tr('status.picker.nobody', {
                    defaultValue: 'Nobody yet. Turn on at least one to share your status.',
                  })
                : tr('status.picker.shownIn', {
                    count: audienceCount,
                    defaultValue: `Shown in ${audienceCount} ${audienceCount === 1 ? 'place' : 'places'}.`,
                  })}
            </p>
            <div className="divide-y divide-border">
              {AUDIENCES.map((a) => (
                <SwitchRow
                  key={a.key}
                  id={`vis-${a.key}`}
                  label={tr(`status.picker.audience.${a.key}.label`, { defaultValue: a.label })}
                  hint={
                    a.hint
                      ? tr(`status.picker.audience.${a.key}.hint`, { defaultValue: a.hint })
                      : undefined
                  }
                  checked={Boolean(form.visibility[a.key])}
                  onCheckedChange={(checked) =>
                    update({ visibility: { ...form.visibility, [a.key]: checked } })
                  }
                />
              ))}
            </div>
          </Section>

          {/* 4 — modes */}
          <Section title={tr('status.picker.modes', { defaultValue: 'Modes' })}>
            <div className="divide-y divide-border">
              <div className="space-y-2 pb-2">
                <SwitchRow
                  id="dnd-switch"
                  label={tr('status.picker.dnd', { defaultValue: 'Do not disturb' })}
                  hint={tr('status.picker.dndHint', { defaultValue: 'Pauses notifications' })}
                  checked={form.dnd !== 'off'}
                  onCheckedChange={(checked) => update({ dnd: checked ? '4h' : 'off' })}
                />
                {form.dnd !== 'off' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <ChoiceChips
                      label={tr('status.picker.dndFor', { defaultValue: 'Do not disturb for' })}
                      options={DND_CHOICES}
                      value={form.dnd}
                      onChange={(dnd) => update({ dnd })}
                    />
                    {form.dnd === 'keep' && status?.dndUntil && (
                      <span className="text-xs text-muted-foreground">
                        {tr('status.picker.dndUntil', {
                          time: formatUntil(status.dndUntil),
                          defaultValue: `On until ${formatUntil(status.dndUntil)}`,
                        })}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2">
                <SwitchRow
                  id="travel-switch"
                  label={tr('status.picker.travelling', { defaultValue: 'Travelling' })}
                  hint={tr('status.picker.travellingHint', {
                    defaultValue: 'Show the city you are visiting',
                  })}
                  checked={form.travelling}
                  onCheckedChange={(travelling) => update({ travelling })}
                />
                {form.travelling && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="travel-city" className="text-xs text-muted-foreground">
                        {tr('status.picker.city', { defaultValue: 'City' })}
                      </Label>
                      <Input
                        id="travel-city"
                        value={form.travel.city_name ?? ''}
                        onChange={(e) =>
                          update({
                            travel: { ...form.travel, city_name: e.target.value || undefined },
                          })
                        }
                        placeholder={tr('status.picker.cityPlaceholder', {
                          defaultValue: 'e.g. Berlin',
                        })}
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="travel-until" className="text-xs text-muted-foreground">
                        {tr('status.picker.until', { defaultValue: 'Until (optional)' })}
                      </Label>
                      <Input
                        id="travel-until"
                        type="date"
                        className="w-full min-w-0 appearance-none"
                        value={form.travel.until ? form.travel.until.slice(0, 10) : ''}
                        onChange={(e) =>
                          update({
                            travel: {
                              ...form.travel,
                              until: e.target.value
                                ? new Date(e.target.value).toISOString()
                                : undefined,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Section>
        </div>

        <div className="flex flex-col gap-2 border-t border-border-hairline px-6 py-4">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            {hasSavedStatus ? (
              <Button type="button" variant="ghost" onClick={onClear} disabled={saving}>
                {tr('status.picker.clear', { defaultValue: 'Clear status' })}
              </Button>
            ) : (
              <span />
            )}
            <Button type="button" onClick={onSave} disabled={saving}>
              {saving && <TrackLoader size={16} />}
              {tr('status.picker.save', { defaultValue: 'Save' })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
