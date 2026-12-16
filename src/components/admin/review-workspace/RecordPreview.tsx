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
  'excerpt',
  'content',
  'body',
  'body_html',
  'dek',
  'intro_md',
  'review_sections',
  'review_picks',
  'route_notes_md',
  'pick_count',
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
  'date',
  'date_end',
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
  body_html: 'Page text',
  dek: 'Short introduction',
  intro_md: 'Introduction',
  review_sections: 'Guide sections',
  review_picks: 'Picks under review',
  route_notes_md: 'Route notes',
  pick_count: 'Guide picks',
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
  collapsed = false,
}: {
  /** Fields already shown elsewhere on the case (e.g. coordinates behind a map link). */
  hide?: string[];
  collapsed?: boolean;
  record: Record<string, unknown>;
  title: string;
  location?: string | null;
  image?: string | null;
  flags: ReviewFlag[];
}) {
  const flagged = new Set(flags.map((flag) => flag.field));
  const sameSummary =
    typeof record.short_description === 'string' &&
    typeof record.description === 'string' &&
    record.short_description.trim().replace(/\s+/g, ' ') ===
      record.description.trim().replace(/\s+/g, ' ');
  const redundantSummary = sameSummary
    ? flagged.has('short_description')
      ? 'description'
      : !hide.includes('description')
        ? 'short_description'
        : null
    : null;
  const rest = FIELDS.filter(
    (key) =>
      !flagged.has(key) && !hide.includes(key) && key !== redundantSummary && !empty(record[key]),
  );
  return (
    <section aria-label="Record preview" className="space-y-4">
      {flags.length > 0 && <h3 className="text-title font-bold">Up for review</h3>}
      {flags.map((flag) => (
        <div
          key={flag.field}
          data-review-flag={flag.field}
          className="space-y-4 rounded-container bg-muted p-4"
        >
          <p className="flex items-center gap-2 text-base font-semibold">
            <AlertTriangle size={16} aria-hidden="true" />
            {label(flag.field)}
          </p>
          <p className="text-sm text-muted-foreground">{flag.reason}</p>
          {'proposed' in flag ? (
            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="min-w-0 p-4">
                <p className="text-xs text-muted-foreground">Current</p>
                {empty(record[flag.field]) ? (
                  <p className="text-muted-foreground">Empty</p>
                ) : (
                  <StructuredValue value={record[flag.field]} field={flag.field} />
                )}
              </div>
              <div className="min-w-0 rounded-element bg-card p-4">
                <p className="text-xs font-semibold">Proposed</p>
                <div className="mt-2">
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
        <details
          open={flags.length || collapsed ? undefined : true}
          className="border-t border-border pt-4"
        >
          <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
            Record details{location ? ` · ${location}` : ''}
          </summary>
          <div className="mt-4 space-y-4">
            {image && <ReviewImage src={image} label={`Image of ${title}`} />}
            {rest.length > 0 && (
              <dl className="space-y-4">
                {rest.map((key) => (
                  <div
                    key={key}
                    className="grid gap-1 text-sm sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4"
                  >
                    <dt className="text-xs text-muted-foreground">{label(key)}</dt>
                    <dd className="min-w-0 whitespace-pre-wrap break-words leading-relaxed">
                      <StructuredValue value={record[key]} field={key} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
