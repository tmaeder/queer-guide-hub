import { ExternalLink, RefreshCw } from '@/components/icons';
import { ReviewImage } from './ReviewMedia';
import { AdminInlineSpinner } from '@/components/admin/primitives/AdminLoading';
import { Button } from '@/components/ui/button';
import { StructuredValue } from '@/components/admin/triage/StructuredDataView';
import { useReviewContext } from '@/hooks/useReviewContext';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewCitations, reviewHttpUrl } from './reviewEvidence';

const FACTS = [
  'status',
  'address',
  'postal_code',
  'latitude',
  'longitude',
  'start_date',
  'end_date',
  'venue_name',
  'category',
  'website',
  'official_website',
  'phone',
  'email',
  'description',
];
const label = (key: string) => key.replace(/_/g, ' ').replace(/^./, (s) => s.toUpperCase());
export function ReviewEvidencePanel({
  item,
  candidateOrganizationId,
}: {
  item: ReviewItem;
  candidateOrganizationId?: string | null;
}) {
  const context = useReviewContext(item, candidateOrganizationId);
  const record = context.data?.record;
  const meta = item.meta ?? {};
  const sources = reviewCitations(meta, record);
  const field = typeof meta.field === 'string' ? meta.field : null;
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
  const change =
    field && record ? (
      <section aria-label="What would change" className="grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-element bg-muted/40 p-2">
          <p className="text-xs text-muted-foreground">Now</p>
          <StructuredValue value={record[field] ?? null} />
        </div>
        <div className="min-w-0 rounded-element bg-muted p-2">
          <p className="text-xs text-muted-foreground">After</p>
          <StructuredValue value={meta.proposed_value ?? null} />
        </div>
      </section>
    ) : null;
  return (
    <div className="space-y-4">
      {item.queue_type === 'liveness' && (
        <p className="text-xs text-muted-foreground">
          A broken link or a past date does not prove closure.
        </p>
      )}
      {change}
      {meta.checks && typeof meta.checks === 'object' ? (
        <section aria-label="Verification checks">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Checks</h3>
          <StructuredValue value={meta.checks} />
        </section>
      ) : null}
      {meta.evidence &&
      typeof meta.evidence === 'object' &&
      Object.keys(meta.evidence).length > 0 ? (
        <section aria-label="Reported evidence">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Reported evidence</h3>
          <StructuredValue value={meta.evidence} />
        </section>
      ) : null}
      {item.queue_type === 'org-link-review' && candidateOrganizationId !== null ? (
        <section aria-label="Proposed business">
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Selected business</h3>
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
      <section aria-label="Source evidence">
        <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Sources</h3>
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
        ) : (
          <p className="text-sm">No source cited. Check one before approving.</p>
        )}
      </section>
      {context.isError && (
        <p role="alert" className="text-sm text-destructive">
          Current record could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void context.refetch()}>
            Reload
          </button>
        </p>
      )}
      {record && (
        <details aria-label="Current record" className="text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
            Current record
          </summary>
          <div className="mt-2 space-y-2">
            <p className="font-medium">
              {String(record.name ?? record.title ?? item.title)}
              {context.data?.location ? ` · ${context.data.location}` : ''}
            </p>
            {image && <ReviewImage src={image} label={`Current cover for ${item.title}`} />}
            <dl className="grid gap-2 sm:grid-cols-2">
              {FACTS.filter((key) => record[key] != null && record[key] !== '').map((key) => (
                <div
                  key={key}
                  className={`min-w-0 ${key === 'description' ? 'sm:col-span-2' : ''}`}
                >
                  <dt className="text-xs text-muted-foreground">{label(key)}</dt>
                  <dd className="leading-relaxed">
                    <StructuredValue value={record[key]} />
                  </dd>
                </div>
              ))}
            </dl>
            <Button
              size="sm"
              variant="ghost"
              disabled={context.isFetching}
              onClick={() => void context.refetch()}
            >
              <RefreshCw size={14} className="mr-2" />
              Reload
            </Button>
          </div>
        </details>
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
