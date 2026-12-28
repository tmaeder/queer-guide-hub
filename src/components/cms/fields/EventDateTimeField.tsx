import { useState } from 'react';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import {
  editorDateProvenance,
  editorEventPrecision,
  eventEditorDateOnlyIso,
  eventWallCandidates,
  instantToEventWall,
  isEventWallDraft,
  validEventEditorZone,
  type EventDateFieldName,
  type EventDatePrecision,
} from '@/lib/cms/eventEditorTime';

/** Only the event registry opts into this field. Generic datetime editors keep
 * their existing behaviour, including other content types' browser times. */
export function EventDateTimeField({
  field,
  value,
  onChange,
  error,
  disabled,
  allValues,
  setFields,
}: FieldProps) {
  const name = field.name as EventDateFieldName;
  const values = allValues ?? {};
  const stored = typeof value === 'string' ? value : '';
  const zone = validEventEditorZone(values.timezone);
  const [modeOverride, setModeOverride] = useState<EventDatePrecision | null>(null);
  const mode =
    modeOverride ??
    (isEventWallDraft(value) ? 'minute' : editorEventPrecision(name, value, values));
  const day = stored.slice(0, 10);
  const draft = isEventWallDraft(value);
  const wall = draft ? stored : instantToEventWall(stored, zone ?? 'UTC');
  // An explicit source day is not midnight local. Never prefill an invented clock
  // when an editor opens "Add time" for an existing date-only event.
  const addingClock =
    mode === 'minute' &&
    modeOverride === 'minute' &&
    editorEventPrecision(name, value, values) === 'day' &&
    !draft;
  const displayed = mode === 'day' ? day : addingClock ? '' : wall;
  const candidates = draft && zone ? eventWallCandidates(stored, zone) : [];
  const localError = draft
    ? !zone
      ? 'Set a valid event timezone before entering a clock time.'
      : candidates.length === 0
        ? 'This local time does not exist in the event timezone. Select a valid time.'
        : candidates.length > 1
          ? 'This clock time occurs twice. Select the intended UTC offset.'
          : 'Select or re-enter the event time to confirm its timezone.'
    : undefined;
  const shownError = localError ?? error;

  const write = (iso: string, precision: EventDatePrecision) => {
    const previous = new Date(stored);
    if (
      !draft &&
      !Number.isNaN(previous.getTime()) &&
      previous.toISOString() === iso &&
      editorEventPrecision(name, value, values) === precision
    ) {
      setModeOverride(null);
      return;
    }
    // Batch both fields so the saved instant and explicit manual precision
    // always agree. Preserve original source evidence, not a new source claim.
    if (setFields)
      setFields({
        [name]: iso,
        field_provenance: editorDateProvenance(values, name, precision, iso),
      });
    else onChange(iso);
    setModeOverride(null);
  };

  const change = (next: string) => {
    if (!next) {
      onChange(null);
      setModeOverride(mode);
      return;
    }
    if (mode === 'day') {
      const iso = eventEditorDateOnlyIso(next, value, name);
      if (iso) write(iso, 'day');
      return;
    }
    const matches = zone ? eventWallCandidates(next, zone) : [];
    if (matches.length === 1) write(matches[0], 'minute');
    else onChange(next); // unresolved wall draft; event validator blocks Save.
  };

  const changeMode = (next: EventDatePrecision) => {
    if (next === mode) return;
    // Cancelling Add time before entering a clock must not alter the source day.
    if (next === 'day' && addingClock) {
      setModeOverride(null);
      return;
    }
    setModeOverride(next);
    if (next === 'day' && stored) {
      const calendarDay =
        addingClock || editorEventPrecision(name, value, values) === 'day'
          ? day
          : wall.slice(0, 10);
      const iso = eventEditorDateOnlyIso(calendarDay, undefined, name);
      if (iso) write(iso, 'day');
    }
  };

  return (
    <FieldWrapper field={field} error={shownError}>
      <div className="space-y-2">
        <select
          aria-label={`${field.label} precision`}
          value={mode}
          onChange={(e) => changeMode(e.target.value as EventDatePrecision)}
          disabled={disabled}
          className="h-9 rounded-element border border-input bg-background px-2 text-sm"
        >
          <option value="minute">Date and time</option>
          <option value="day">Date only (time unknown)</option>
        </select>
        <input
          id={field.name}
          type={mode === 'day' ? 'date' : 'datetime-local'}
          value={displayed}
          onChange={(e) => change(e.target.value)}
          disabled={disabled}
          aria-invalid={!!shownError}
          aria-describedby={shownError ? `${field.name}-error` : `${field.name}-zone`}
          className="w-full h-10 px-4 py-2 rounded-element text-sm border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        />
        <p id={`${field.name}-zone`} className="text-xs text-muted-foreground">
          {mode === 'day'
            ? 'Calendar date only; no clock time is assumed.'
            : zone
              ? `Event timezone: ${zone}. Changing the timezone does not change the stored instant.`
              : 'No valid event timezone set. Existing instant shown in UTC; set the event timezone before entering a new time.'}
          {addingClock ? ` Recorded date: ${day}. Enter the date and exact local time.` : ''}
        </p>
        {mode === 'minute' && draft && candidates.length > 0 && (
          <div className="space-y-1">
            {candidates.map((iso) => (
              <button
                key={iso}
                type="button"
                disabled={disabled}
                onClick={() => write(iso, 'minute')}
                className="block rounded-element border border-input px-4 py-2 text-sm"
              >
                {iso.slice(0, 16).replace('T', ' ')} UTC
              </button>
            ))}
          </div>
        )}
      </div>
    </FieldWrapper>
  );
}
