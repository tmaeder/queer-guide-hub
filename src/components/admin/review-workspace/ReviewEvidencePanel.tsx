import { ExternalLink } from '@/components/icons';
import { RecordPreview, type ReviewFlag } from './RecordPreview';
import { AdminInlineSpinner } from '@/components/admin/primitives/AdminLoading';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { useReviewContext } from '@/hooks/useReviewContext';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewCitations, reviewHttpUrl } from './reviewEvidence';
import { ReviewThumb } from './ReviewMedia';
import { HistoricalAidsChEvidence } from './HistoricalAidsChEvidence';
import { publicEventMappingDetails } from './cityMappingScope';

const label = (key: string) => key.replace(/_/g, ' ').replace(/^./, (s) => s.toUpperCase());
/** Detector checks as short rows: booleans read Yes / No, the long reason sits last. */
function CheckList({ checks }: { checks: Record<string, unknown> }) {
  const rows = Object.entries(checks).filter(
    ([key, value]) => key !== 'reason' && value !== null && value !== undefined && value !== '',
  );
  return (
    <dl className="space-y-0.5 text-sm">
      {rows.map(([key, value]) => (
        <div key={key} className="flex gap-2">
          <dt className="w-36 shrink-0 text-xs text-muted-foreground">{label(key)}</dt>
          <dd className="min-w-0 break-words">
            {typeof value === 'boolean' ? (
              <span className={value ? '' : 'font-semibold'}>{value ? 'Yes' : 'No'}</span>
            ) : typeof value === 'object' ? (
              <StructuredValue value={value} />
            ) : (
              String(value)
            )}
          </dd>
        </div>
      ))}
      {typeof checks.reason === 'string' && (
        <p className="pt-1 text-xs text-muted-foreground">{checks.reason}</p>
      )}
    </dl>
  );
}

/** The country check in one sentence, with the pin one tap away. */
function CountryCheck({
  checks,
  latitude,
  longitude,
}: {
  checks: Record<string, unknown>;
  latitude: unknown;
  longitude: unknown;
}) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  const pinned =
    latitude != null && longitude != null && Number.isFinite(lat) && Number.isFinite(lng);
  const where = typeof checks.polygon_country === 'string' ? checks.polygon_country : null;
  const assigned = typeof checks.country_code === 'string' ? checks.country_code : null;
  return (
    <div className="space-y-1 text-sm">
      <p>
        {checks.country_match === true
          ? `The pin is in ${assigned ?? 'the assigned country'}.`
          : where
            ? `The pin is in ${where}, but the place is filed under ${assigned ?? 'another country'}.`
            : `The pin is in no country (open sea or a disputed area). Filed under ${assigned ?? 'no country'}.`}
      </p>
      {pinned && (
        <a
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=9/${lat}/${lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-8 items-center gap-1 text-xs underline underline-offset-4"
        >
          View pin on map ({lat.toFixed(3)}, {lng.toFixed(3)})
          <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function ReviewEvidencePanel({
  item,
  candidateOrganizationId,
  flags,
  hideFields = [],
  hideSourceStatus = false,
}: {
  item: ReviewItem;
  candidateOrganizationId?: string | null;
  /** Extra parts of the record that need a person (e.g. missing publication fields). */
  flags?: ReviewFlag[];
  hideFields?: string[];
  hideSourceStatus?: boolean;
}) {
  const context = useReviewContext(item, candidateOrganizationId);
  const publicMapping = publicEventMappingDetails(item);
  const mappingScope = context.data?.cityMappingScope;
  const record = context.data?.record;
  const meta = item.meta ?? {};
  const evidence =
    hideSourceStatus && meta.evidence && typeof meta.evidence === 'object'
      ? Object.fromEntries(Object.entries(meta.evidence).filter(([key]) => key !== 'status'))
      : meta.evidence;
  const sources = reviewCitations(meta, record);
  const proposal =
    meta.proposed_value &&
    typeof meta.proposed_value === 'object' &&
    !Array.isArray(meta.proposed_value)
      ? (meta.proposed_value as Record<string, unknown>)
      : null;
  const current =
    meta.current_value &&
    typeof meta.current_value === 'object' &&
    !Array.isArray(meta.current_value)
      ? (meta.current_value as Record<string, unknown>)
      : null;
  const field =
    typeof meta.field === 'string'
      ? meta.field
      : typeof proposal?.field === 'string'
        ? proposal.field
        : null;
  const proposedValue = proposal && 'value' in proposal ? proposal.value : meta.proposed_value;
  const currentValue = current && 'value' in current ? current.value : meta.current_value;
  const locale =
    typeof meta.locale === 'string'
      ? meta.locale
      : typeof proposal?.locale === 'string'
        ? proposal.locale
        : null;
  const translation = meta.suggestion_type === 'translation';
  const location =
    meta.review_type === 'city_link_conflict'
      ? (meta.details as
          | {
              reason?: string;
              linked_city?: string;
              linked_region?: string;
              expected_region?: string;
              member_count?: number;
              restricted?: boolean;
              mapping_source?: string;
            }
          | undefined)
      : undefined;
  const requestFields = [
    'message',
    'notes',
    'review_type',
    'details',
    'metadata',
    'reason_code',
    'previous_reason',
    'matched_name',
    'proposed_role_kind',
    ...(!record ? ['description'] : []),
  ].filter((key) => meta[key] !== null && meta[key] !== undefined && meta[key] !== '');
  const related = context.data?.related;
  const image =
    [
      record?.curated_image_url,
      record?.cover_image_url,
      record?.image_url,
      record?.logo_url,
      Array.isArray(record?.images) ? record.images[0] : null,
    ]
      .map(reviewHttpUrl)
      .find((url): url is string => !!url) ?? null;
  const allFlags: ReviewFlag[] = [
    ...(field
      ? [
          {
            field,
            reason: 'Proposed change. Approve only if a source supports it.',
            proposed: proposedValue ?? null,
          },
        ]
      : []),
    ...(flags ?? []).filter((flag) => flag.field !== field),
  ].filter((flag) => !hideFields.includes(flag.field));
  // Without a loaded record, fall back to the proposal snapshot.
  const change =
    'proposed_value' in meta ? (
      <section aria-label="What would change" className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 rounded-element bg-muted p-4">
          <p className="text-xs text-muted-foreground">Value at proposal time</p>
          <StructuredValue value={currentValue ?? null} field={field ?? undefined} />
        </div>
        <div className="min-w-0 rounded-element bg-muted p-4">
          <p className="text-xs text-muted-foreground">Proposed</p>
          <StructuredValue value={proposedValue ?? null} field={field ?? undefined} />
        </div>
      </section>
    ) : null;
  return (
    <div className="space-y-6">
      {(field || translation) && (
        <p aria-label="Proposal target" className="text-sm font-medium">
          {field ? label(field) : 'Proposed text'}
          {translation
            ? ` · ${locale ? `${locale.toUpperCase()} translation` : 'Translation · target language not recorded'}`
            : ''}
        </p>
      )}
      {(!record || !field) && change}
      <HistoricalAidsChEvidence item={item} />
      {location?.linked_city ? (
        <section aria-label="Review request" className="space-y-2">
          <div className="grid gap-4 rounded-element bg-muted p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Linked city</p>
              <p className="mt-1 font-semibold">
                {[location.linked_city, location.linked_region].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {location.expected_region && location.expected_region !== location.linked_region
                  ? 'Conflicting region'
                  : 'Reason for review'}
              </p>
              <p className="mt-1 font-semibold">
                {location.expected_region && location.expected_region !== location.linked_region
                  ? location.expected_region
                  : location.reason === 'distant city'
                    ? 'Map pin over 30 km away'
                    : location.reason}
              </p>
            </div>
          </div>
          {location.member_count && (
            <div className="space-y-1">
              <p className="font-semibold">
                Original finding: {location.member_count} records from{' '}
                {location.mapping_source || 'this source'}.
              </p>
              {publicMapping &&
                (context.isFetching ? (
                  <p role="status" className="text-sm">
                    Checking current mapping members…
                  </p>
                ) : !context.isError &&
                  mappingScope?.original_count != null &&
                  mappingScope.still_linked_count != null ? (
                  <>
                    <p className="text-sm font-medium">
                      {mappingScope.still_linked_count} of {mappingScope.original_count} original
                      records still link to this city.
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {mappingScope.changed_link_count ?? 0} changed links;{' '}
                      {mappingScope.unavailable_count ?? 0} unavailable.{' '}
                      {mappingScope.current_mapping_count ?? 0} still match the original mapping
                      evidence.
                    </p>
                    {mappingScope.evidence_current !== true && (
                      <p role="status" className="text-sm font-medium">
                        This snapshot has changed. Wait for the mapping scan and refresh before
                        deciding.
                      </p>
                    )}
                  </>
                ) : (
                  <p role="status" className="text-sm">
                    Current mapping evidence is unavailable. Refresh before deciding.
                  </p>
                ))}
              {publicMapping && (
                <button
                  type="button"
                  className="min-h-8 text-sm underline underline-offset-4"
                  disabled={context.isFetching}
                  onClick={() => void context.refetch()}
                >
                  Refresh mapping evidence
                </button>
              )}
              {!publicMapping && (
                <p className="text-xs text-muted-foreground">
                  Membership is recorded at the last mapping scan.
                </p>
              )}
            </div>
          )}
          {location.restricted && (
            <p className="text-sm font-medium">
              Protected location. Public coordinates may be approximate.
            </p>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Original finding
            </summary>
            {requestFields.map((key) => (
              <div key={key}>
                <strong>{label(key)}</strong>
                <StructuredValue value={meta[key]} />
              </div>
            ))}
          </details>
        </section>
      ) : (
        requestFields.length > 0 && (
          <section aria-label="Review request" className="space-y-2">
            <h3 className="text-base font-semibold">Review request</h3>
            <dl className="space-y-2">
              {requestFields.map((key) => (
                <div key={key}>
                  <dt className="text-xs text-muted-foreground">{label(key)}</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words text-sm">
                    <StructuredValue value={meta[key]} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )
      )}
      {meta.proposal && typeof meta.proposal === 'object' ? (
        <section aria-label="Classification proposal" className="space-y-2">
          <h3 className="text-base font-semibold">Classification proposal</h3>
          <StructuredValue value={meta.proposal} />
          {item.queue_type === 'venue-kind' && (
            <p className="text-xs text-muted-foreground">
              Check the address and source. A matching place name alone does not establish that this
              is a non-venue.
            </p>
          )}
        </section>
      ) : null}
      {related && related.label !== 'Applicant' && (
        <section
          aria-label={
            item.queue_type === 'tag-merges' ? 'Tag merge direction' : 'Record comparison'
          }
          className="grid gap-4 sm:grid-cols-2"
        >
          <section aria-label="Current record" className="min-w-0 space-y-2">
            <h3 className="text-base font-semibold">
              {item.queue_type === 'tag-merges' ? 'Keep this tag' : 'First milestone'}
            </h3>
            <p className="font-medium">
              {String(
                record?.name ??
                  record?.title ??
                  meta.canonical_name ??
                  'Current record unavailable',
              )}
            </p>
            {record && (
              <RecordPreview
                record={record}
                title={item.title}
                flags={allFlags}
                hide={hideFields}
              />
            )}
          </section>
          <section aria-label={related.label} className="min-w-0 space-y-2">
            <h3 className="text-base font-semibold">
              {item.queue_type === 'tag-merges' ? 'Merge this tag' : related.label}
            </h3>
            {related.record ? (
              <>
                <p className="font-medium">
                  {String(
                    related.record.name ??
                      related.record.title ??
                      meta.duplicate_name ??
                      'Unnamed record',
                  )}
                </p>
                <RecordPreview record={related.record} title={related.label} flags={[]} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Could not load {related.label.toLowerCase()}. Reload the evidence before approving.
              </p>
            )}
          </section>
        </section>
      )}
      {related?.label === 'Applicant' && (
        <section aria-label="Applicant" className="space-y-2">
          <h3 className="text-base font-semibold">Applicant</h3>
          {related.record ? (
            <div className="flex items-center gap-2">
              {typeof related.record.avatar_url === 'string' && (
                <ReviewThumb
                  src={reviewHttpUrl(related.record.avatar_url)}
                  name={String(related.record.display_name || 'Applicant')}
                />
              )}
              <p className="font-medium">
                {String(related.record.display_name || 'Unnamed member')}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Applicant profile unavailable. Reload the evidence before approving.
            </p>
          )}
        </section>
      )}
      {related && (!related.record || !record) && !context.isError && (
        <button
          type="button"
          className="min-h-8 text-sm underline underline-offset-4"
          onClick={() => void context.refetch()}
        >
          Reload evidence
        </button>
      )}
      {item.queue_type === 'liveness' && (
        <p className="text-xs text-muted-foreground">
          A broken link or a past date does not prove closure.
        </p>
      )}
      {meta.checks && typeof meta.checks === 'object' ? (
        <section aria-label="Verification checks">
          <h3 className="mb-4 text-base font-semibold">Up for review</h3>
          {'country_match' in (meta.checks as Record<string, unknown>) ? (
            <CountryCheck
              checks={meta.checks as Record<string, unknown>}
              latitude={record?.latitude}
              longitude={record?.longitude}
            />
          ) : (
            <CheckList checks={meta.checks as Record<string, unknown>} />
          )}
        </section>
      ) : null}
      {(!related || related.label === 'Applicant') && (record || flags?.length) ? (
        <>
          <RecordPreview
            record={record ?? {}}
            title={item.title}
            location={context.data?.location}
            image={image}
            flags={allFlags}
            hide={[
              ...hideFields,
              ...(meta.checks && typeof meta.checks === 'object' && 'country_match' in meta.checks
                ? ['latitude', 'longitude']
                : []),
            ]}
          />
        </>
      ) : null}
      {evidence && typeof evidence === 'object' && Object.keys(evidence).length > 0 ? (
        <section aria-label="Reported evidence">
          <h3 className="mb-4 text-base font-semibold">Reported evidence</h3>
          <StructuredValue value={evidence} />
        </section>
      ) : null}
      {item.queue_type === 'org-link-review' && candidateOrganizationId !== null ? (
        <section aria-label="Proposed business">
          <h3 className="mb-4 text-base font-semibold">Selected business</h3>
          {context.data?.candidate ? (
            <StructuredValue value={context.data.candidate} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {context.isFetching ? (
                <AdminInlineSpinner />
              ) : (
                'Unavailable. Choose a business or reload.'
              )}
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            Same name is not proof. Compare location and website.
          </p>
        </section>
      ) : null}
      {sources.length > 0 && (
        <section aria-label="Source evidence">
          <h3 className="mb-4 text-base font-semibold">Sources</h3>
          {sources.length ? (
            <ul className="space-y-2">
              {sources.map((source) => (
                <li key={`${source.url}:${source.quote ?? ''}`} className="min-w-0 text-sm">
                  {source.quote && (
                    <blockquote className="whitespace-pre-wrap leading-relaxed">
                      “{source.quote}”
                    </blockquote>
                  )}
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="no-underline inline-flex max-w-full items-center gap-1 break-all text-xs text-muted-foreground underline-offset-4 hover:underline"
                  >
                    {source.label}
                    <ExternalLink size={12} className="shrink-0" />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      )}
      {context.isError && (
        <p role="alert" className="text-sm text-destructive">
          Current record could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void context.refetch()}>
            Reload
          </button>
        </p>
      )}

      {!!context.data?.signals.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
            Existence signals ({context.data.signals.length})
          </summary>
          <div className="divide-y divide-border">
            {context.data.signals.map((signal, index) => (
              <div key={index} className="py-2">
                <StructuredValue value={signal} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
