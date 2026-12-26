import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useVenueStatusCheck,
  VenueStatusError,
  type VenueStatusAnswer,
} from '@/hooks/useVenueStatusCheck';

/**
 * Asks signed-in members whether a presumed-closed venue is open. The answer is
 * private evidence for an admin; it changes nothing on the page. Renders
 * nothing when the question is not offered (signed out, new account, countries
 * where a stored visit is a risk).
 */
export function VenueStatusCheck({ venueId }: { venueId: string }) {
  const { t } = useTranslation();
  const id = useId();
  const { data, submit, withdraw } = useVenueStatusCheck(venueId);
  const [draft, setDraft] = useState<{
    answer?: VenueStatusAnswer;
    note?: string;
    link?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!data?.eligible) return null;

  const answer = draft.answer ?? data.answer ?? null;
  const note = draft.note ?? data.note ?? '';
  const link = draft.link ?? data.link ?? '';
  const change = (next: typeof draft) => {
    setDraft((old) => ({ ...old, ...next }));
    setDone(null);
    setError(null);
  };
  const options: { value: VenueStatusAnswer; label: string }[] = [
    { value: 'open', label: t('venues.statusCheck.open', 'Open') },
    { value: 'closed', label: t('venues.statusCheck.closed', 'Closed') },
    { value: 'not_sure', label: t('venues.statusCheck.notSure', 'Not sure') },
  ];

  const run = async (action: () => Promise<void>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      setDraft({});
      setDone(message);
    } catch (e) {
      const reason = e instanceof VenueStatusError ? e.reason : null;
      setError(
        reason === 'rate_limited'
          ? t(
              'venues.statusCheck.rateLimited',
              'You have answered for 10 places today. Try again tomorrow.',
            )
          : reason === 'invalid_link'
            ? t(
                'venues.statusCheck.invalidLink',
                'Enter a full web address, starting with https://.',
              )
            : t('venues.statusCheck.error', 'Your answer could not be saved. Try again.'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-4 rounded-container bg-card p-4 shadow-soft sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-title">
          {t('venues.statusCheck.title', 'Were you here recently? Open or closed?')}
        </h2>
        <p id={`${id}-privacy`} className="text-sm text-muted-foreground">
          {t(
            'venues.statusCheck.privacy',
            'We are not sure this place still exists. Your answer is private: we check it and never show who answered.',
          )}
        </p>
      </div>
      <fieldset disabled={busy} aria-describedby={`${id}-privacy`}>
        <legend className="sr-only">{t('venues.statusCheck.label', 'Your answer')}</legend>
        <div className="flex flex-wrap gap-2">
          {options.map((option) => (
            <label
              key={option.value}
              className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-element bg-surface-container px-4 py-2 text-sm font-medium has-[:checked]:bg-foreground has-[:checked]:text-background"
            >
              <input
                type="radio"
                name={`${id}-answer`}
                value={option.value}
                checked={answer === option.value}
                onChange={() => change({ answer: option.value })}
                className="accent-current"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      {answer && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-note`}>
              {t('venues.statusCheck.note', 'What did you see? (optional)')}
            </Label>
            <Textarea
              id={`${id}-note`}
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => change({ note: e.target.value })}
              aria-describedby={`${id}-note-hint`}
            />
            <p id={`${id}-note-hint`} className="text-xs text-muted-foreground">
              {t('venues.statusCheck.noteHint', 'Leave out names and other personal details.')}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-link`}>
              {t('venues.statusCheck.link', 'Link that shows it (optional)')}
            </Label>
            <Input
              id={`${id}-link`}
              type="url"
              maxLength={500}
              placeholder="https://"
              value={link}
              onChange={(e) => change({ link: e.target.value })}
            />
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm">
          {done}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!answer || busy}
          onClick={() =>
            answer &&
            void run(
              () => submit(answer, note.trim(), link.trim()),
              t('venues.statusCheck.saved', 'Thank you. We will check it.'),
            )
          }
        >
          {busy
            ? t('venues.statusCheck.saving', 'Saving…')
            : data.answer
              ? t('venues.statusCheck.update', 'Update answer')
              : t('venues.statusCheck.submit', 'Send answer')}
        </Button>
        {data.answer && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(withdraw, t('venues.statusCheck.withdrawn', 'Your answer is deleted.'))
            }
          >
            {t('venues.statusCheck.withdraw', 'Delete answer')}
          </Button>
        )}
      </div>
    </section>
  );
}
