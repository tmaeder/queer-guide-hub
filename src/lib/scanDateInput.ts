/**
 * Start and end are shown with the device's own date/time picker, so both read
 * the same way (and in the user's locale) instead of as raw ISO strings. The
 * scanner returns either a date (`2027-07-15`) or a local date-time
 * (`2025-03-07T13:00:00`); anything else stays a plain text field.
 */
export function dateInputProps(value: string): { type: string; value: string } {
  if (value === '') return { type: 'datetime-local', value };
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { type: 'date', value };
  const m = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (m) return { type: 'datetime-local', value: `${m[1]}T${m[2]}` };
  return { type: 'text', value };
}
