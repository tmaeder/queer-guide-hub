import { ArrowLeft } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { useReviewCase } from '@/hooks/useReviewCase';
import {
  machineRecommendation,
  reviewAge,
  reviewConfidence,
  reviewImage,
  reviewQuestion,
  reviewTypeLabel,
  isVenueMatchReview,
} from './reviewContracts';
import { ReviewThumb } from './ReviewMedia';
import { reviewBlockerAction, reviewEntityTable, reviewHttpUrl } from './reviewEvidence';
import { JevReviewStatus } from './JevReviewStatus';

function BusinessQuestion({ id }: { id: string }) {
  const { data } = useReviewCase(id);
  const business = data?.business_context;
  if (!business) return <>Check this business’s catalogue link</>;
  const target = business.surviving_organization;
  if (target && (!target.id || !business.organization.id || target.id !== business.organization.id))
    return <>Do these profiles describe the same business?</>;
  return business.surviving_venue ? (
    <>Does this business belong to this venue?</>
  ) : (
    <>Does this business need a linked catalogue record?</>
  );
}

export function ReviewDecisionHeader({
  item,
  onBack,
  busy = false,
}: {
  item: ReviewItem;
  onBack?: () => void;
  busy?: boolean;
}) {
  const { openEditor } = useAdminShell();
  const recommendation = machineRecommendation(item);
  const confidence = reviewConfidence(item.confidence_score);
  const research = item.research_recommendation;
  const hasResearchSuggestion = Boolean(recommendation && item.queue_type !== 'news-quality');
  const image = reviewImage(item);
  const age = reviewAge(item.created_at);
  const reviewCase = item.meta.review_case as
    | { stage?: string; outcome?: { reason?: string } }
    | undefined;
  const blocker = reviewCase?.stage === 'blocked' ? reviewCase.outcome?.reason : undefined;
  const metadata = [
    reviewTypeLabel(item),
    item.source_label,
    age && `${age} waiting`,
    !hasResearchSuggestion && confidence !== null &&
      `Detection confidence: ${Math.round(confidence * 100)}%`,
  ].filter(Boolean);
  return (
    <section
      aria-label="Decision summary"
      className="shrink-0 space-y-4 border-b border-border bg-card px-4 py-4 md:px-6"
    >
      <div className="flex items-start gap-4">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 min-h-10 md:hidden"
            onClick={onBack}
            disabled={busy}
            aria-label="Back to list"
          >
            <ArrowLeft size={16} />
          </Button>
        )}
        {image && <ReviewThumb src={image} name={item.title} size="md" />}
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-sans text-title font-bold tracking-tight sm:text-headline">
            {item.queue_type === 'review-case' &&
            (item.meta.review_case as { family?: string } | undefined)?.family ===
              'business_link' ? (
              <BusinessQuestion id={item.id} />
            ) : (
              reviewQuestion(item)
            )}
          </h2>
          <h3 className="mt-2 break-words text-base font-medium">{item.title}</h3>
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {[...new Set(metadata)].join(' · ')}
            {item.overdue && ' · overdue'}
          </p>
          {blocker ? (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Automatic approval on hold.</span>{' '}
              {blocker === 'insufficient_confidence'
                ? 'The review decision did not reach its confidence threshold.'
                : reviewBlockerAction(blocker)}
            </p>
          ) : item.queue_type === 'review-case' ? (
            <JevReviewStatus caseId={item.id} blockedOnly />
          ) : null}
        </div>
        {item.entity_id &&
          item.entity_table &&
          item.queue_type !== 'review-group' &&
          !isVenueMatchReview(item) &&
          !(
            item.queue_type === 'review-case' &&
            ['city_identity', 'venue'].includes(
              (item.meta.review_case as { family?: string } | undefined)?.family ?? '',
            )
          ) && (
            <Button
              size="sm"
              variant="outline"
              className="min-h-10 shrink-0"
              data-review-action="edit"
              disabled={busy}
              onClick={() => openEditor(reviewEntityTable(item.entity_table)!, item.entity_id!)}
            >
              Edit
            </Button>
          )}
      </div>
      {hasResearchSuggestion && (
        <div className="border-l-2 border-border pl-4 text-xs text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Research suggests: {recommendation}</span>
            {research?.reason && ` · ${research.reason}`}
          </p>
          {!!research?.evidence.length && (
            <details className="mt-2">
              <summary className="cursor-pointer">
                Recommendation sources ({research.evidence.length})
              </summary>
              <ul aria-label="Research evidence" className="mt-2 space-y-2">
                {research.evidence.map((e, i) => {
                  const url = reviewHttpUrl(e.url);
                  return (
                    <li key={`${e.url ?? ''}-${i}`} className="min-w-0">
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-words underline underline-offset-4"
                        >
                          {new URL(url).hostname.replace(/^www\./, '')}
                        </a>
                      )}
                      {e.quote && (
                        <p className="mt-1 whitespace-pre-wrap break-words">“{e.quote}”</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
