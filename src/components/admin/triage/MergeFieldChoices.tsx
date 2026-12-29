import { Button } from '@/components/ui/button';
import { StructuredValue } from './StructuredDataView';

export interface MergeRecord {
  id: string;
  label: string;
  values: Record<string, unknown>;
}

interface Props {
  /** Unique per merge: groups the radio buttons. */
  name: string;
  /** The surviving record first. */
  records: MergeRecord[];
  /** What the merge writes when nothing is chosen. */
  automatic: Record<string, unknown>;
  /** field → id of the record whose value is taken. */
  choices: Record<string, string>;
  onChange: (choices: Record<string, string>) => void;
  disabled?: boolean;
  lockedFields?: readonly string[];
  notice?: string;
  /** Readable names for linked records: id → label. */
  references?: Record<string, string>;
  /** Optional source-specific display only. Raw values and choices remain unchanged. */
  formatValue?: (value: unknown, field: string, record?: MergeRecord) => string | undefined;
}

const PRIORITY = [
  'name',
  'title',
  'start_date',
  'end_date',
  'venue_id',
  'venue_name',
  'website',
  'description',
  'bio',
  'address',
  'phone',
  'email',
];
const rank = (field: string) => {
  const index = PRIORITY.indexOf(field);
  return index < 0 ? PRIORITY.length : index;
};

const empty = (value: unknown): boolean =>
  value == null || value === '' || (typeof value === 'object' && Object.values(value).every(empty));

/** One value per field, picked from any of the records being merged. */
export function MergeFieldChoices({
  name,
  records,
  automatic,
  choices,
  onChange,
  disabled,
  lockedFields = [],
  notice,
  references,
  formatValue,
}: Props) {
  const text = (record: MergeRecord, field: string) => JSON.stringify(record.values[field]);
  const labelOf = (field: string) =>
    field === 'venue_id' ? 'linked venue' : field.replace(/_/g, ' ');
  const show = (value: unknown, field: string, record?: MergeRecord) =>
    formatValue?.(value, field, record) ??
    (field === 'venue_id' && typeof value === 'string' ? (
      <span>{references?.[value] ?? value}</span>
    ) : (
      <StructuredValue value={value} field={field} />
    ));
  const fields = Object.keys(records[0].values)
    .filter((field) => records.some((record) => !empty(record.values[field])))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const identical = fields.filter((field) =>
    records.every((record) => text(record, field) === text(records[0], field)),
  );
  const different = fields.filter((field) => !identical.includes(field));

  // The record whose value the automatic merge would keep. Picking it is the
  // same as leaving the field on automatic, so it is not stored as a choice.
  const suggested = (field: string): string | null =>
    records.find((record) => text(record, field) === JSON.stringify(automatic[field]))?.id ?? null;

  function choose(field: string, sourceId: string | null) {
    const next = { ...choices };
    if (sourceId && sourceId !== suggested(field)) next[field] = sourceId;
    else delete next[field];
    onChange(next);
  }

  return (
    <section aria-labelledby={`merge-fields-${name}`} className="pb-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`merge-fields-${name}`} className="font-semibold">
            Choose merged values
          </h3>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Pick one record for each field. The suggested record is pre-selected: it keeps existing
            values and fills eligible gaps. Changes apply when you confirm the merge.
          </p>
        </div>
        {Object.keys(choices).length > 0 && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange({})}>
            Reset choices
          </Button>
        )}
      </div>
      {notice && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {notice}
        </p>
      )}
      <div className="space-y-4">
        {different.map((field) => {
          const label = labelOf(field);
          const suggestion = suggested(field);
          const selected = choices[field] ?? suggestion ?? 'automatic';
          return (
            <fieldset
              key={field}
              disabled={disabled || lockedFields.includes(field)}
              className="min-w-0 rounded-container bg-muted/40 p-4"
            >
              <legend className="px-1 text-sm font-semibold capitalize">
                {label}
                {lockedFields.includes(field) && ' · Keeping verified record'}
              </legend>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {records.map((record) => (
                  <label
                    key={record.id}
                    className="flex min-w-0 cursor-pointer items-start gap-2 rounded-element bg-background p-4 text-sm has-[:checked]:ring-2 has-[:checked]:ring-foreground"
                  >
                    <input
                      type="radio"
                      name={`merge-${name}-${field}`}
                      value={record.id}
                      checked={selected === record.id}
                      onChange={() => choose(field, record.id)}
                      className="mt-1 shrink-0 accent-foreground"
                    />
                    <span className="min-w-0 break-words">
                      <span className="mb-1 block text-xs text-muted-foreground">
                        {record.label}
                        {record.id === suggestion && ' · Suggested'}
                      </span>
                      {show(record.values[field], field, record)}
                    </span>
                  </label>
                ))}
                {!suggestion && (
                  <label className="flex items-center gap-2 text-xs sm:col-span-2">
                    <input
                      type="radio"
                      name={`merge-${name}-${field}`}
                      value="automatic"
                      checked={selected === 'automatic'}
                      onChange={() => choose(field, null)}
                      className="accent-foreground"
                    />
                    Automatic
                  </label>
                )}
              </div>
              {selected === 'automatic' && (
                <div className="mt-4 min-w-0 break-words text-sm">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                    Merged value
                  </span>
                  {show(automatic[field], field)}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>
      {identical.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {identical.length} unchanged field{identical.length === 1 ? '' : 's'} · same in{' '}
            {records.length === 2 ? 'both' : 'all'} records
          </summary>
          <dl className="mt-2 divide-y divide-border">
            {identical.map((field) => (
              <div key={field} className="py-2">
                <dt className="text-xs capitalize text-muted-foreground">{labelOf(field)}</dt>
                <dd className="mt-1 min-w-0 break-words">
                  {formatValue &&
                  new Set(records.map((record) => formatValue(record.values[field], field, record)))
                    .size > 1 ? (
                    <ul className="space-y-1">
                      {records.map((record) => (
                        <li key={record.id}>
                          {record.label}: {show(record.values[field], field, record)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    show(records[0].values[field], field, records[0])
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
