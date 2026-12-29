/**
 * Asks for the date parts a scanned flyer does not print. One answer covers
 * every event that lacks the same part; submitting stays blocked until then.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateInYear, type DateAnswer } from '@/lib/scanDateQuestion';
import {
  weekdayOf,
  type DateQuestion,
  type MissingDatePart,
} from '../../../supabase/functions/_shared/scan-event-date';

export interface DateQuestionItem {
  key: string;
  title: string;
  /** The date as printed. */
  printed: string;
  question: DateQuestion | null;
  open: MissingDatePart[];
  answer: DateAnswer;
  /** Set when the submitter typed a start for this event themselves. */
  editedStart?: string;
}

interface Props {
  items: DateQuestionItem[];
  onAnswer: (answers: Record<string, DateAnswer>) => void;
}

export function ScanDateQuestions({ items, onAnswer }: Props) {
  const { t, i18n } = useTranslation();
  const [otherYear, setOtherYear] = useState('');

  const asks = (part: MissingDatePart) =>
    items.filter((i) =>
      i.editedStart ? i.open.includes(part) : i.question?.missing.includes(part),
    );
  const yearItems = asks('year');
  const timeItems = asks('time');
  const dateItems = asks('date');
  if (yearItems.length + timeItems.length + dateItems.length === 0) return null;

  const formatDate = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(i18n?.language || undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

  // Option n = the n-th next time each printed day comes round, so a programme
  // running from December into January gets both of its years at once.
  const options = [0, 1]
    .map((n) => {
      const dates = yearItems.map((i) => i.question?.occurrences[n]);
      const known = dates.filter((d): d is string => !!d);
      const weekdays = yearItems.filter((i) => i.question?.weekday !== null);
      return {
        n,
        complete: known.length === yearItems.length && known.length > 0,
        label:
          known.length === 1
            ? formatDate(known[0])
            : [...new Set(known.map((d) => d.slice(0, 4)))].sort().join(' / '),
        fits:
          weekdays.length > 0 &&
          weekdays.every((i) => {
            const d = i.question?.occurrences[n];
            return !!d && weekdayOf(d) === i.question?.weekday;
          }),
        pressed: yearItems.every((i) => i.answer.date === i.question?.occurrences[n]),
      };
    })
    .filter((o) => o.complete)
    .sort((a, b) => Number(b.fits) - Number(a.fits));

  const applyYear = (year: string) => {
    setOtherYear(year);
    const answers: Record<string, DateAnswer> = {};
    for (const i of yearItems) {
      const date = i.question?.month_day ? dateInYear(year, i.question.month_day) : null;
      if (date) answers[i.key] = { date };
    }
    onAnswer(answers);
  };

  const setTime = (time: string | null | undefined) =>
    onAnswer(Object.fromEntries(timeItems.map((i) => [i.key, { time }])));
  const firstTime = timeItems[0]?.answer.time;

  const printedYear = [...new Set(yearItems.map((i) => i.printed).filter(Boolean))].slice(0, 3);

  return (
    <section
      className="rounded-element bg-surface-container p-4 mb-4 flex flex-col gap-4"
      aria-label={t('submission.dateQuestion.title', 'The date is incomplete')}
      data-testid="scan-date-questions"
    >
      {yearItems.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">
            {t('submission.dateQuestion.year', 'No year is printed. Which year is right?')}
          </p>
          {printedYear.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('submission.dateQuestion.printed', 'Printed: {{text}}', {
                text: printedYear.join(' · '),
              })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {options.map((o) => (
              <Button
                key={o.n}
                type="button"
                size="sm"
                variant={o.pressed ? 'default' : 'outline'}
                aria-pressed={o.pressed}
                onClick={() => {
                  setOtherYear('');
                  onAnswer(
                    Object.fromEntries(
                      yearItems.map((i) => [i.key, { date: i.question?.occurrences[o.n] }]),
                    ),
                  );
                }}
              >
                {o.label}
              </Button>
            ))}
            <Input
              type="number"
              inputMode="numeric"
              min={2000}
              max={2099}
              value={otherYear}
              onChange={(e) => applyYear(e.target.value)}
              placeholder={t('submission.dateQuestion.otherYear', 'Other year')}
              aria-label={t('submission.dateQuestion.otherYear', 'Other year')}
              className="h-8 w-40 text-sm"
            />
          </div>
          {options
            .filter((o) => o.fits)
            .map((o) => (
              <p key={o.n} className="text-xs text-muted-foreground">
                {o.label} {t('submission.dateQuestion.weekdayFits', 'fits the printed weekday')}
              </p>
            ))}
        </div>
      )}

      {dateItems.map((i) => (
        <label key={i.key} className="flex flex-col gap-2">
          <span className="text-sm font-semibold">
            {i.title}: {t('submission.dateQuestion.date', 'No clear date was found. When is it?')}
          </span>
          {i.printed && (
            <span className="text-xs text-muted-foreground">
              {t('submission.dateQuestion.printed', 'Printed: {{text}}', {
                text: i.printed,
              })}
            </span>
          )}
          <Input
            type="date"
            value={i.answer.date ?? ''}
            onChange={(e) => onAnswer({ [i.key]: { date: e.target.value || undefined } })}
            className="h-8 w-48 text-sm"
          />
        </label>
      ))}

      {timeItems.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">
            {t('submission.dateQuestion.time', 'No time is printed. When does it start?')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="time"
              value={firstTime ?? ''}
              onChange={(e) => setTime(e.target.value || undefined)}
              aria-label={t('submission.dateQuestion.startTime', 'Start time')}
              className="h-8 w-32 text-sm"
            />
            <Button
              type="button"
              size="sm"
              variant={firstTime === null ? 'default' : 'outline'}
              aria-pressed={firstTime === null}
              onClick={() => setTime(null)}
            >
              {t('submission.dateQuestion.timeUnknown', 'Time unknown')}
            </Button>
          </div>
        </div>
      )}

      {(yearItems.length > 1 || timeItems.length > 1) && (
        <p className="text-xs text-muted-foreground">
          {t(
            'submission.dateQuestion.forAll',
            'Your answer applies to every event it is missing from. You can change each one below.',
          )}
        </p>
      )}
    </section>
  );
}
