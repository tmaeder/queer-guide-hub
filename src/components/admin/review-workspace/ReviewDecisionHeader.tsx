import { ArrowLeft } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import type { ReviewItem } from '@/hooks/useAdminReview';
import {
  HUMAN_REASON_LABEL,
  machineRecommendation,
  reviewAge,
  reviewImage,
  reviewQuestion,
  reviewTypeLabel,
} from './reviewContracts';
import { ReviewThumb } from './ReviewMedia';

/**
 * One compact header for every case: the question, the record it is about, and the machine's
 * recommendation on one line. Approve and Reject stay in each detail body, because those carry the
 * queue-specific gates (namesake confirmation, canonical keep_id, the outing-safety confirm); "Use
 * recommendation" clicks that body's own button, so it passes through the same gates.
 */
export function ReviewDecisionHeader({
  item,
  onUseRecommendation,
  onBack,
}: {
  item: ReviewItem;
  onUseRecommendation: (action: 'approve' | 'reject') => void;
  /** Mobile only: return to the list. */
  onBack?: () => void;
}) {
  const { openEditor } = useAdminShell();
  const recommendation = machineRecommendation(item);
  const why = item.human_reason ? HUMAN_REASON_LABEL[item.human_reason] : null;
  const score = item.confidence_score;
  const age = reviewAge(item.created_at);
  const meta = [reviewTypeLabel(item), age && `waiting ${age}`].filter(Boolean).join(' · ');
  return (
    <section
      aria-label="Decision summary"
      className="shrink-0 space-y-2 border-b border-border px-4 py-2 md:px-6"
    >
      <div className="flex items-center gap-1">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 md:hidden"
            onClick={onBack}
            aria-label="Back to list"
          >
            <ArrowLeft size={16} />
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          {item.source_label}
          {item.overdue && ' · overdue'}
        </p>
      </div>
      <h2 className="font-sans text-base font-semibold leading-snug">{reviewQuestion(item)}</h2>
      {why && <p className="text-xs text-muted-foreground">{why}</p>}
      <div className="flex items-center gap-2">
        <ReviewThumb src={reviewImage(item)} name={item.title} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{item.title}</p>
          <p className="line-clamp-2 break-words text-xs text-muted-foreground">{meta}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">
          Machine:{' '}
          <span className="font-semibold text-foreground">
            {recommendation === 'approve'
              ? 'approve'
              : recommendation === 'reject'
                ? 'reject'
                : 'no recommendation'}
          </span>
          {typeof score === 'number' &&
            Number.isFinite(score) &&
            ` · ${Math.round(score * 100)}% confident`}
        </span>
        <span className="ml-auto flex gap-1">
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
              Edit
            </Button>
          )}
        </span>
      </div>
    </section>
  );
}
