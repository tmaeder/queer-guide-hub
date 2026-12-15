import { ReviewThumb } from '@/components/admin/review-workspace/ReviewMedia';
import { RecordPreview } from '@/components/admin/review-workspace/RecordPreview';

import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { StructuredValue } from './StructuredDataView';
import { reviewEntityTable } from '@/components/admin/review-workspace/reviewEvidence';

interface EntityPreviewCardProps {
  item: TriageItem;
  entityData: Record<string, unknown> | null;
}

/** Keys not worth showing in the fallback — already in detail header or internal */
const HIDDEN_KEYS = new Set([
  'id',
  'entity_id',
  'entity_table',
  'queue_type',
  'content_type',
  'title',
  'subtitle',
  'status',
  'confidence_score',
  'created_at',
  'updated_at',
  'has_diff',
  'reporter_id',
  'source',
  'meta',
  'normalized_data',
  'raw_data',
  'source_data',
  'priority_score',
]);

function formatFieldKey(key: string): string {
  const text = key.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function FallbackPreview({ item }: { item: TriageItem }) {
  const meta = (item.meta ?? {}) as Record<string, unknown>;
  // A field proposal reads as a before/after pair, the same shape as the evidence panel.
  if ('proposed_value' in meta) {
    return (
      <div className="space-y-4 px-4 py-6 md:px-6">
        {typeof meta.field === 'string' && (
          <p className="text-xs text-muted-foreground">{formatFieldKey(meta.field)}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 rounded-element bg-muted p-4">
            <p className="text-xs text-muted-foreground">Value at proposal time</p>
            <StructuredValue
              value={meta.current_value ?? null}
              field={typeof meta.field === 'string' ? meta.field : undefined}
            />
          </div>
          <div className="min-w-0 rounded-element bg-muted p-4">
            <p className="text-xs text-muted-foreground">Proposed</p>
            <StructuredValue
              value={meta.proposed_value ?? null}
              field={typeof meta.field === 'string' ? meta.field : undefined}
            />
          </div>
        </div>
      </div>
    );
  }
  const metaFields = Object.entries(meta).filter(
    ([k, v]) => !HIDDEN_KEYS.has(k) && v !== null && v !== undefined && v !== '',
  );
  return (
    <div className="space-y-4 px-4 py-6 md:px-6">
      {item.subtitle && <p className="text-xs text-muted-foreground">{item.subtitle}</p>}
      {metaFields.length > 0 && (
        <dl className="space-y-1">
          {metaFields.map(([key, value]) => (
            <div key={key} className="flex gap-2 text-xs">
              <dt className="w-28 shrink-0 text-muted-foreground">{formatFieldKey(key)}</dt>
              <dd className="min-w-0 break-words">
                <StructuredValue value={value} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {metaFields.length === 0 && !item.subtitle && <AdminEmpty noun="preview data" />}
    </div>
  );
}

const pick = (row: Record<string, unknown>, keys: string[]): string | null => {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
};
const httpUrl = (value: unknown) =>
  typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null;
const firstImage = (row: Record<string, unknown>) =>
  httpUrl(row.image_url) ??
  httpUrl(row.cover_image_url) ??
  httpUrl(row.logo_url) ??
  (Array.isArray(row.images) ? httpUrl(row.images[0]) : null);

/** One compact record card for every entity type: image, name, key facts, short description. */
function RecordCard({
  row,
  fallbackTitle,
}: {
  row: Record<string, unknown>;
  fallbackTitle: string;
}) {
  const name = pick(row, ['name', 'title']) ?? fallbackTitle;
  const kind = pick(row, ['category', 'event_type', 'profession', 'venue_type', 'type']);
  const place = [
    pick(row, ['venue_name']),
    pick(row, ['city', 'city_name']),
    pick(row, ['country', 'country_code']),
  ]
    .filter(Boolean)
    .join(' · ');
  const when = pick(row, ['start_date', 'published_at', 'birth_date']);
  const description = pick(row, ['short_description', 'description', 'excerpt', 'bio']);
  const link = httpUrl(row.website) ?? httpUrl(row.url) ?? httpUrl(row.ticket_url);
  return (
    <div className="space-y-4 px-4 py-6 md:px-6">
      <div className="flex items-center gap-2">
        <ReviewThumb src={firstImage(row)} name={name} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-title font-bold">{name}</p>
          {(kind || place) && (
            <p className="truncate text-xs text-muted-foreground">
              {[kind, place].filter(Boolean).join(' · ')}
            </p>
          )}
          {when && (
            <p className="text-xs text-muted-foreground tabular-nums">{when.slice(0, 10)}</p>
          )}
        </div>
      </div>
      {description && (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{description}</p>
      )}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-8 items-center text-xs underline underline-offset-4"
        >
          {link.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0]}
        </a>
      )}
    </div>
  );
}

const CARD_TABLES = new Set(['venues', 'events', 'news_articles', 'personalities']);
const RECORD_TABLES = new Set([
  'cities',
  'countries',
  'queer_villages',
  'marketplace_listings',
  'marketplace_brands',
  'organizations',
  'hotels',
  'cms_content',
  'cms_pages',
  'guides',
  'unified_tags',
  'milestones',
  'community_groups',
]);

export function EntityPreviewCard({ item, entityData }: EntityPreviewCardProps) {
  const table = reviewEntityTable(item.entity_table ?? item.content_type);
  const meta = (item.meta ?? {}) as Record<string, unknown>;
  if (entityData && item.queue_type === 'news-quality') {
    const articleUrl = httpUrl(entityData.url) ?? httpUrl(entityData.website);
    const decision = entityData.quality_decision;
    const findings =
      decision && typeof decision === 'object' && !Array.isArray(decision)
        ? Object.fromEntries(
            Object.entries(decision).filter(
              ([key]) => !['cleaned_body', 'cleanedBody'].includes(key),
            ),
          )
        : (decision ?? meta);
    const articleText =
      entityData.content ||
      entityData.excerpt ||
      entityData.description ||
      'Article text unavailable';
    const quality =
      findings && typeof findings === 'object' ? (findings as Record<string, unknown>) : {};
    const summary = [quality.excerpt, entityData.excerpt].find(
      (value): value is string => typeof value === 'string' && !!value.trim(),
    );
    const proposed =
      decision && typeof decision === 'object'
        ? ((decision as Record<string, unknown>).cleaned_body ??
          (decision as Record<string, unknown>).cleanedBody)
        : null;
    const proposedText = typeof proposed === 'string' ? proposed.trim() : '';
    const changedText = proposedText && proposedText !== String(articleText).trim();
    return (
      <div className="space-y-4 px-4 py-6 md:px-6">
        <section aria-label="Article quality findings" className="space-y-2">
          <p className="text-sm">
            Check accuracy, relevance and readable text against the original source. Passing this
            review records quality approval.
          </p>
          {typeof quality.reason === 'string' && (
            <p className="text-sm font-medium">{quality.reason}</p>
          )}
          {Array.isArray(quality.warnings) && quality.warnings.length > 0 && (
            <StructuredValue value={quality.warnings} />
          )}
          {summary && <p className="text-sm leading-relaxed">{summary.trim()}</p>}
        </section>
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Read article{changedText ? ' and suggested cleanup' : ''}
          </summary>
          <section aria-label="Article text" className="mt-4 space-y-2">
            <h3 className="text-base font-semibold">
              {changedText ? 'Current article text' : 'Article text'}
            </h3>
            <StructuredValue value={articleText} field="content" />
          </section>
          {changedText && (
            <section aria-label="Proposed article text" className="space-y-2">
              <h3 className="text-base font-semibold">Proposed article text</h3>
              <StructuredValue value={proposedText} field="content" />
            </section>
          )}
        </details>
        {articleUrl && (
          <a
            href={articleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-8 items-center text-xs underline underline-offset-4"
          >
            Original article
          </a>
        )}
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Quality diagnostics
          </summary>
          <div className="mt-4">
            <StructuredValue value={findings} />
          </div>
        </details>
      </div>
    );
  }
  // A field proposal on a loaded record: preview the whole record with that field marked.
  if (entityData && typeof meta.field === 'string' && 'proposed_value' in meta) {
    return (
      <div className="px-4 py-6 md:px-6">
        <RecordPreview
          record={entityData}
          title={item.title}
          flags={[
            {
              field: meta.field,
              reason: 'Proposed change. Approve only if a source supports it.',
              proposed: meta.proposed_value ?? null,
            },
          ]}
        />
      </div>
    );
  }
  if (!entityData || (!CARD_TABLES.has(table ?? '') && !RECORD_TABLES.has(table ?? ''))) {
    return <FallbackPreview item={item} />;
  }
  return (
    <>
      {CARD_TABLES.has(table ?? '') ? (
        <RecordCard row={entityData} fallbackTitle={item.title} />
      ) : (
        <div className="px-4 py-6 md:px-6">
          <RecordPreview record={entityData} title={item.title} flags={[]} />
        </div>
      )}
      {['moderation', 'automation', 'tags', 'entity-links'].includes(item.queue_type) && (
        <FallbackPreview item={item} />
      )}
    </>
  );
}
