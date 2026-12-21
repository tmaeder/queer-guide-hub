import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import { useCountrySubdivisions } from '@/hooks/useCountrySubdivisions';

/**
 * "State/Province" select: offers only the first-level subdivisions of the
 * country chosen in the same form (read through relatedFields.country_id).
 *
 * The column it writes stays free text, so three cases keep working:
 *   - a stored value that is not on the list (an old spelling, an
 *     abbreviation) is kept and shown as its own option until someone picks
 *     another one; nothing is rewritten just by opening the form;
 *   - no country chosen yet: the select is disabled and says why;
 *   - a country with no subdivisions on file: a plain text input, as before.
 */
export function SubdivisionSelectField({
  field,
  value,
  onChange,
  error,
  disabled,
  allValues,
}: FieldProps) {
  const countryIdField = field.relatedFields?.country_id;
  const countryId = countryIdField && allValues ? String(allValues[countryIdField] ?? '') : '';
  const { data: options = [], isLoading } = useCountrySubdivisions(countryId || null);

  const stringValue = typeof value === 'string' ? value : '';
  const describedBy = error
    ? `${field.name}-error`
    : field.helpText
      ? `${field.name}-help`
      : undefined;

  if (countryId && !isLoading && options.length === 0) {
    return (
      <FieldWrapper field={field} error={error}>
        <input
          id={field.name}
          type="text"
          value={stringValue}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          className="w-full h-10 px-4 py-2 rounded-element text-sm border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        />
      </FieldWrapper>
    );
  }

  // A stored value that differs from a list entry only in case selects that
  // entry; anything else is kept as an extra option.
  const match = options.find((o) => o.name.toLowerCase() === stringValue.trim().toLowerCase());
  const selected = match ? match.name : stringValue;
  const keepCurrent = stringValue !== '' && !match;

  const placeholder = !countryId
    ? 'Choose a country first'
    : isLoading
      ? 'Loading…'
      : field.placeholder || 'Select…';

  return (
    <FieldWrapper field={field} error={error}>
      <select
        id={field.name}
        value={selected}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        disabled={disabled || !countryId || isLoading}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        className={`
          w-full h-10 px-4 py-2 rounded-element text-sm
          border border-input bg-background
          focus:outline-none focus:ring-2 focus:ring-ring
          disabled:cursor-not-allowed disabled:opacity-50
          appearance-none
          bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E')]
          bg-[length:16px_16px]
          bg-[position:right_8px_center]
          bg-no-repeat
          pr-8
        `}
      >
        <option value="">{placeholder}</option>
        {keepCurrent && <option value={stringValue}>{stringValue} (not in list)</option>}
        {options.map((o) => (
          <option key={o.code} value={o.name}>
            {o.name}
          </option>
        ))}
      </select>
    </FieldWrapper>
  );
}
