import { AlertTriangle } from '@/components/icons';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { ReviewImage } from './ReviewMedia';

/** A part of the record a person has to look at, and why. */
export interface ReviewFlag {
  field: string;
  reason: string;
  /** Present when the review proposes a new value for this field. */
  proposed?: unknown;
}

/** Fields worth showing, in reading order. Anything else stays in Technical details. */
const FIELDS = [
  'short_description',
  'description',
  'bio',
  'lgbti_connection',
  'lgbti_details',
  'profession',
  'category',
  'event_type',
  'venue_name',
  'address',
  'postal_code',
  'city',
  'country',
  'start_date',
  'end_date',
  'latitude',
  'longitude',
  'website',
  'official_website',
  'phone',
  'email',
  'accessibility_attributes',
  'tags',
];

const LABELS: Record<string, string> = {
  short_description: 'Short summary',
  description: 'Summary',
  lgbti_details: 'Community explanation',
  lgbti_connection: 'Connection category',
  accessibility_attributes: 'Accessibility',
  official_website: 'Website',
  event_type: 'Event type',
  venue_name: 'Venue',
  postal_code: 'Postcode',
};
const label = (key: string) =>
  LABELS[key] ?? key.replace(/_/g, ' ').replace(/^./, (s) => s.toUpperCase());
const empty = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

/**
 * The whole record as a reader would meet it, with every part that needs a person marked
 * "Review" and moved to the top. Flagged fields show even when empty, because a missing value
 * is often exactly what has to be decided.
 */
export function RecordPreview({
  record,
  title,
  location,
  image,
  flags,
  hide = [],
}: {
  /** Fields already shown elsewhere on the case (e.g. coordinates behind a map link). */
  hide?: string[];
  record: Record<string, unknown>;
  title: string;
  location?: string | null;
  image?: string | null;
  flags: ReviewFlag[];
}) {
  const flagged = new Set(flags.map((flag) => flag.field));
  const rest = FIELDS.filter(
    (key) => !flagged.has(key) && !hide.includes(key) && !empty(record[key]),
  );
  return (
    <section aria-label="Record preview" className="space-y-2">
      {flags.length > 0 && <h3 className="text-xs font-semibold">Up for review</h3>}
      {flags.map((flag) => (
        <div
          key={flag.field}
          data-review-flag={flag.field}
          className="space-y-1 rounded-element bg-muted p-2"
        >
          <p className="flex items-center gap-1 text-xs font-semibold">
            <AlertTriangle size={12} aria-hidden="true" />
            {label(flag.field)}
          </p>
          <p className="text-xs text-muted-foreground">{flag.reason}</p>
          {'proposed' in flag ? (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Now</p>
                {empty(record[flag.field]) ? (
                  <p className="text-muted-foreground">Empty</p>
                ) : (
                  <StructuredValue value={record[flag.field]} field={flag.field} />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">After</p>
                <div className="font-semibold">
                  <StructuredValue value={flag.proposed ?? null} field={flag.field} />
                </div>
              </div>
            </div>
          ) : empty(record[flag.field]) ? (
            <p className="text-sm text-muted-foreground">Empty</p>
          ) : (
            <div className="text-sm">
              <StructuredValue value={record[flag.field]} field={flag.field} />
            </div>
          )}
        </div>
      ))}
      {(image || rest.length > 0) && (
        <h3 className="pt-2 text-xs font-semibold">Preview{location ? ` · ${location}` : ''}</h3>
      )}
      {image && <ReviewImage src={image} label={`Image of ${title}`} />}
      {rest.length > 0 && (
        <dl className="space-y-1">
          {rest.map((key) => (
            <div key={key} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 text-sm">
              <dt className="text-xs text-muted-foreground">{label(key)}</dt>
              <dd
                className={
                  key === 'description' || key === 'bio' || key === 'lgbti_details'
                    ? 'line-clamp-4 break-words leading-relaxed'
                    : 'break-words'
                }
              >
                <StructuredValue value={record[key]} field={key} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
