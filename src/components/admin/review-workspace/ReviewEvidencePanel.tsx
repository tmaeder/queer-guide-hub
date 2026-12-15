import { ExternalLink } from '@/components/icons';
import { RecordPreview, type ReviewFlag } from './RecordPreview';
import { AdminInlineSpinner } from '@/components/admin/primitives/AdminLoading';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { useReviewContext } from '@/hooks/useReviewContext';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewCitations, reviewHttpUrl } from './reviewEvidence';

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
}: {
  item: ReviewItem;
  candidateOrganizationId?: string | null;
  /** Extra parts of the record that need a person (e.g. missing publication fields). */
  flags?: ReviewFlag[];
  hideFields?: string[];
}) {
  const context = useReviewContext(item, candidateOrganizationId);
  const record = context.data?.record;
  const meta = item.meta ?? {};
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
      {record || flags?.length ? (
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
      {meta.evidence &&
      typeof meta.evidence === 'object' &&
      Object.keys(meta.evidence).length > 0 ? (
        <section aria-label="Reported evidence">
          <h3 className="mb-4 text-base font-semibold">Reported evidence</h3>
          <StructuredValue value={meta.evidence} />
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
