import { ReviewThumb } from '@/components/admin/review-workspace/ReviewMedia';
import { RecordPreview } from '@/components/admin/review-workspace/RecordPreview';

import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { StructuredValue } from './StructuredDataView';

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
      <div className="space-y-2 px-4 py-2 md:px-6">
        {typeof meta.field === 'string' && (
          <p className="text-xs text-muted-foreground">{formatFieldKey(meta.field)}</p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 rounded-element bg-muted/40 p-2">
            <p className="text-xs text-muted-foreground">Now</p>
            <StructuredValue
              value={meta.current_value ?? null}
              field={typeof meta.field === 'string' ? meta.field : undefined}
            />
          </div>
          <div className="min-w-0 rounded-element bg-muted p-2">
            <p className="text-xs text-muted-foreground">After</p>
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
    <div className="space-y-2 px-4 py-2 md:px-6">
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
    <div className="space-y-2 px-4 py-2 md:px-6">
      <div className="flex items-center gap-2">
        <ReviewThumb src={firstImage(row)} name={name} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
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
        <p className="line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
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

export function EntityPreviewCard({ item, entityData }: EntityPreviewCardProps) {
  const table = item.entity_table ?? item.content_type;
  const meta = (item.meta ?? {}) as Record<string, unknown>;
  // A field proposal on a loaded record: preview the whole record with that field marked.
  if (entityData && typeof meta.field === 'string' && 'proposed_value' in meta) {
    return (
      <div className="px-4 py-2 md:px-6">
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
  if (!entityData || !CARD_TABLES.has(table ?? '')) {
    return <FallbackPreview item={item} />;
  }
  return <RecordCard row={entityData} fallbackTitle={item.title} />;
}
