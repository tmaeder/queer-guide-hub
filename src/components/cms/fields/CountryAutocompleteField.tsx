import { useCallback, useRef } from 'react';
import { FieldWrapper } from './FieldWrapper';
import type { FieldProps } from './FieldRenderer';
import { CountryAutocomplete, type Country } from '@/components/ui/country-autocomplete';

/**
 * Country autocomplete field for the CMS.
 * Wraps CountryAutocomplete and auto-sets country_id FK via setFields.
 * Clears city/city_id (and state, when mapped) only when the country id genuinely changes to a
 * different non-null country. Skips clearing on null (dropdown open / blur
 * reconciliation) or when the id is unchanged — fixes the "city cleared on
 * country dropdown open" bug.
 */
export function CountryAutocompleteField({
  field,
  value,
  onChange,
  error,
  disabled,
  setFields,
  allValues,
}: FieldProps) {
  const countryIdField = field.relatedFields?.country_id;
  const currentCountryId =
    countryIdField && allValues ? String(allValues[countryIdField] ?? '') : '';

  // Seed from the record's existing FK. Left at null, the very first selection
  // reads as "changed to a different country" even when the user re-picked the
  // one already stored, and the city would be cleared underneath them.
  const prevCountryIdRef = useRef<string | null>(currentCountryId || null);

  const handleCountrySelect = useCallback(
    (country: Country | null) => {
      if (!setFields || !field.relatedFields) return;

      const map = field.relatedFields;
      const nextId = country?.id ?? null;
      const prevId = prevCountryIdRef.current;

      const updates: Record<string, unknown> = {};

      if (map.country_id) {
        updates[map.country_id] = nextId;
      }

      const changedToDifferentCountry = nextId !== null && nextId !== prevId;
      if (changedToDifferentCountry) {
        if (map.city) updates[map.city] = '';
        if (map.city_id) updates[map.city_id] = null;
        // A state belongs to the old country, so it goes with the city.
        if (map.state) updates[map.state] = null;
      }

      prevCountryIdRef.current = nextId;

      if (Object.keys(updates).length > 0) {
        setFields(updates);
      }
    },
    [setFields, field.relatedFields],
  );

  return (
    <FieldWrapper field={field} error={error}>
      <CountryAutocomplete
        id={field.name}
        value={String(value ?? '')}
        valueId={currentCountryId || null}
        onValueChange={(name) => onChange(name)}
        onCountrySelect={handleCountrySelect}
        placeholder={field.placeholder || 'Select a country...'}
        required={field.required}
        disabled={disabled}
        error={!!error}
        ariaDescribedBy={
          error ? `${field.name}-error` : field.helpText ? `${field.name}-help` : undefined
        }
      />
    </FieldWrapper>
  );
}
