import { useCallback, useMemo } from 'react';
import { Check } from '@/components/icons';
import { cn } from '@/lib/utils';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';

/**
 * Multi-select field for the 'multiselect' type. Value is string[].
 *
 * ONE control: every option is a toggle button (aria-pressed) and the
 * selected ones fill ink with a check. It used to be a scrolling checkbox
 * list PLUS a row of removable chips repeating the same selection, so every
 * choice was shown twice and part of the list hid below the fold.
 * Both callers (organisation roles, venue audience) have ≤10 options, so all
 * of them fit without scrolling.
 */
export function MultiSelectField({ field, value, onChange, error, disabled }: FieldProps) {
  const selectedValues = useMemo<string[]>(
    () => (Array.isArray(value) ? (value as string[]) : []),
    [value],
  );

  const options = field.options ?? [];

  const toggleValue = useCallback(
    (optionValue: string) => {
      if (disabled) return;
      onChange(
        selectedValues.includes(optionValue)
          ? selectedValues.filter((v) => v !== optionValue)
          : [...selectedValues, optionValue],
      );
    },
    [selectedValues, onChange, disabled],
  );

  // A stored value with no option (vocabulary drift) must stay visible and
  // removable, or a save would silently keep a value nobody can see.
  const unknownValues = selectedValues.filter((v) => !options.some((o) => o.value === v));
  const allOptions = [...options, ...unknownValues.map((v) => ({ value: v, label: v }))];

  return (
    <FieldWrapper field={field} error={error}>
      {allOptions.length === 0 ? (
        <p className="text-xs text-muted-foreground">No options available</p>
      ) : (
        <div
          role="group"
          aria-label={field.label}
          aria-describedby={
            error ? `${field.name}-error` : field.helpText ? `${field.name}-help` : undefined
          }
          className="flex flex-wrap gap-2"
        >
          {allOptions.map((opt) => {
            const isSelected = selectedValues.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isSelected}
                disabled={disabled}
                onClick={() => toggleValue(opt.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-element border px-2.5 py-1.5 text-sm transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                  isSelected
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-input bg-background hover:bg-muted',
                )}
              >
                {isSelected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
      {selectedValues.length > 0 && (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {selectedValues.length} selected
        </p>
      )}
    </FieldWrapper>
  );
}
