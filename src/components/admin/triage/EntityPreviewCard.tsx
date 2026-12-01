import { ReviewThumb } from '@/components/admin/review-workspace/ReviewMedia';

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
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function FallbackPreview({ item }: { item: TriageItem }) {
  // Extract visible fields from meta (structured, not JSON dump)
  const metaFields = item.meta
    ? Object.entries(item.meta).filter(
        ([k, v]) => !HIDDEN_KEYS.has(k) && v !== null && v !== undefined && v !== '',
      )
    : [];

  return (
    <div className="p-2 space-y-2">
      {item.subtitle && <p className="text-xs text-muted-foreground">{item.subtitle}</p>}

      {metaFields.length > 0 && (
        <div className="divide-y bg-muted">
          {metaFields.map(([key, value]) => (
            <div key={key} className="flex gap-2 px-4 py-2 text-xs">
              <span className="text-muted-foreground shrink-0 w-28 text-2xs uppercase tracking-wider">
                {formatFieldKey(key)}
              </span>
              <span className="min-w-0 break-words">
                <StructuredValue value={value} />
              </span>
            </div>
          ))}
        </div>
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
    <div className="space-y-2 p-2">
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
  if (!entityData || !CARD_TABLES.has(table ?? '')) {
    return <FallbackPreview item={item} />;
  }
  return <RecordCard row={entityData} fallbackTitle={item.title} />;
}
