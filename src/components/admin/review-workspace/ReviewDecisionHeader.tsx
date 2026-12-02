import { ArrowLeft } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import type { ReviewItem } from '@/hooks/useAdminReview';
import {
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
  const research = item.research_recommendation;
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
      <div className="flex items-center gap-2">
        <ReviewThumb src={reviewImage(item)} name={item.title} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{item.title}</p>
          <p className="line-clamp-2 break-words text-xs text-muted-foreground">{meta}</p>
        </div>
        {item.entity_id && item.entity_table && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-10 shrink-0"
            data-review-action="edit"
            onClick={() => openEditor(item.entity_table!, item.entity_id!)}
          >
            Edit
          </Button>
        )}
      </div>
      {recommendation && (
        <div className="flex items-start gap-2 text-xs">
          {research ? (
            <div className="min-w-0 space-y-1">
              <p className="text-muted-foreground">
                Suggested:{' '}
                <span className="font-semibold capitalize text-foreground">{recommendation}</span> —{' '}
                {research.reason}
              </p>
              {research.evidence.length > 0 && (
                <ul aria-label="Research evidence" className="space-y-1">
                  {research.evidence.map((e, i) => (
                    <li key={`${e.url ?? ''}-${i}`} className="min-w-0">
                      {e.url && (
                        <a
                          href={e.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all underline"
                        >
                          {e.url}
                        </a>
                      )}
                      {e.quote && (
                        <span className="line-clamp-2 text-muted-foreground">
                          &ldquo;{e.quote}&rdquo;
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground">
              Machine suggests{' '}
              <span className="font-semibold text-foreground">{recommendation}</span>
              {typeof score === 'number' &&
                Number.isFinite(score) &&
                ` · ${Math.round(score * 100)}%`}
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            className="ml-auto min-h-10 shrink-0"
            onClick={() => onUseRecommendation(recommendation)}
          >
            Use it
          </Button>
        </div>
      )}
    </section>
  );
}
