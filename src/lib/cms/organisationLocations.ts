import { venueContentType } from '@/config/contentTypes/venue';
import { validateAgainstRegistry } from './zodFromFields';

/** Existing unchanged branches cannot prevent an identity-only correction. */
export function validateOrganisationLocations(value: unknown, original: unknown): string | null {
  if (!Array.isArray(value)) return 'Locations must be a list.';
  const prior = Array.isArray(original) ? (original as Record<string, unknown>[]) : [];
  for (const [index, row] of value.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row))
      return `Location ${index + 1} is invalid.`;
    const location = row as Record<string, unknown>;
    const before = location.id ? prior.find((item) => item.id === location.id) : null;
    if (before && JSON.stringify(before) === JSON.stringify(location)) continue;
    const schema = validateAgainstRegistry(venueContentType, {
      ...location,
      ...Object.fromEntries(
        ['website', 'email', 'phone', 'booking_url']
          .filter((key) => location[key] === '')
          .map((key) => [key, null]),
      ),
    });
    if (!schema.ok) return `Location ${index + 1}: ${schema.issues[0].message}`;
    const validation = venueContentType.validate?.(location);
    if (validation && !validation.isValid)
      return `Location ${index + 1}: ${validation.errors[0].message}`;
  }
  return null;
}

const isBlank = (value: unknown) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);

/** Rewritten by the database on purpose, so an unchanged value proves nothing. */
const NORMALISED = new Set([
  ...[
    'country',
    'state',
    'city',
    'address',
    'postal_code',
    'phone',
    'website',
    'email',
    'instagram',
  ],
]);

/**
 * The first location edit the server did not store, as "Location 1: Closed on",
 * or null.
 */
export function unsavedLocationEdit(
  submitted: unknown,
  original: unknown,
  stored: unknown,
): string | null {
  const rows = (value: unknown) =>
    Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  for (const [index, row] of rows(submitted).entries()) {
    const before = rows(original).find((item) => item.id && item.id === row.id);
    const after = rows(stored).find((item) => item.id && item.id === row.id);
    if (!before || !after) continue;
    for (const field of venueContentType.fields) {
      if (field.readOnly || field.virtual) continue;
      const [was, wanted, now] = [before, row, after].map((item) => item[field.name]);
      if (JSON.stringify(was) === JSON.stringify(wanted)) continue;
      if (isBlank(was) && isBlank(wanted)) continue;
      const lost = isBlank(wanted) ? !isBlank(now) : isBlank(now);
      const ignored = !NORMALISED.has(field.name) && JSON.stringify(now) === JSON.stringify(was);
      if (lost || ignored) return `Location ${index + 1}: ${field.label}`;
    }
  }
  return null;
}
