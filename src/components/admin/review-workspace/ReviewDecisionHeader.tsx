import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { HUMAN_REASON_LABEL, machineRecommendation } from './reviewContracts';

/**
 * One header for every case: why a person is asked, what changed, the machine recommendation and
 * Edit. Approve and Reject stay in each detail body, because those carry the queue-specific gates
 * (namesake confirmation, canonical keep_id, the outing-safety confirm); "Use recommendation"
 * clicks that body's own button, so it passes through the same gates.
 */
export function ReviewDecisionHeader({
  item,
  onUseRecommendation,
}: {
  item: ReviewItem;
  onUseRecommendation: (action: 'approve' | 'reject') => void;
}) {
  const { openEditor } = useAdminShell();
  const recommendation = machineRecommendation(item);
  const reason = item.human_reason ? HUMAN_REASON_LABEL[item.human_reason] : null;
  const score = item.confidence_score;
  return (
    <section
      aria-label="Decision summary"
      className="shrink-0 space-y-2 border-b border-border px-4 py-4 md:px-6"
    >
      {reason && (
        <p className="text-sm font-semibold">
          <span className="sr-only">Why you: </span>
          {reason}
        </p>
      )}
      <p className="break-words text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{item.source_label}</span>
        {item.subtitle ? ` · ${item.subtitle}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">
          Machine recommends:{' '}
          <span className="font-semibold">
            {recommendation === 'approve'
              ? 'Approve'
              : recommendation === 'reject'
                ? 'Reject'
                : 'No recommendation'}
          </span>
          {typeof score === 'number' && Number.isFinite(score) && (
            <span className="text-muted-foreground"> · {Math.round(score * 100)}% confidence</span>
          )}
        </span>
        {recommendation && (
          <Button
            size="sm"
            variant="outline"
            className="min-h-10"
            onClick={() => onUseRecommendation(recommendation)}
          >
            Use recommendation
          </Button>
        )}
        {item.entity_id && item.entity_table && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-10"
            data-review-action="edit"
            onClick={() => openEditor(item.entity_table!, item.entity_id!)}
          >
            Edit record
          </Button>
        )}
      </div>
    </section>
  );
}
