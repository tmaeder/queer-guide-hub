import type { SavedQuality } from '@/lib/cms/quality';

export function QualityCaseLinks({ row }: { row: SavedQuality }) {
  if (!row.cases?.length) return null;
  return (
    <div className="space-y-1 text-xs">
      <strong>Review queue · {row.cases.length} open</strong>
      {row.cases.map(({ id, label, title, reason }) => (
        <a
          key={id}
          className="block break-words underline underline-offset-2"
          href={'/admin?selected=review-case:' + id}
          target="_blank"
          rel="noopener noreferrer"
        >
          {[
            label || 'Review case',
            title !== row.record_label && title,
            reason?.replaceAll('_', ' '),
          ]
            .filter(Boolean)
            .join(' · ')}
        </a>
      ))}
    </div>
  );
}
