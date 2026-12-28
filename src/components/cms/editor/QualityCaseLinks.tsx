import type { SavedQuality } from '@/lib/cms/quality';

const reviewReasons: Record<string, string> = {
  'entity-tag-rules-v1': 'Verify source evidence',
  event_title_variant: 'Compare titles and programmes',
  event_same_venue_title_word: 'Compare events at the same venue',
  festival_identity_review: 'Check festival dates and identity',
  no_active_products: 'Check catalogue and brand identity',
};

export function QualityCaseLinks({ row }: { row: SavedQuality }) {
  if (!row.cases?.length) return null;
  return (
    <div className="space-y-1 text-xs">
      <strong>Review queue · {row.cases.length} open</strong>
      {row.cases.map(({ id, target, label, title, reason }) => (
        <a
          key={id}
          className="block break-words underline underline-offset-2"
          href={'/admin?selected=' + (target || 'review-case:' + id)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {[
            label || 'Review case',
            title !== row.record_label && title,
            reason && (reviewReasons[reason] ?? reason.replaceAll('_', ' ')),
          ]
            .filter(Boolean)
            .join(' · ')}
        </a>
      ))}
    </div>
  );
}
