import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight } from '@/components/icons';
import { cn } from '@/lib/utils';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { reviewAge, reviewImage, reviewQuestion, reviewTypeLabel } from './reviewContracts';
import { ReviewThumb } from './ReviewMedia';
import { reviewBlockerAction } from './reviewEvidence';

/** Group header: the shared question and how many cases ask it. */
export function ReviewGroupHeader({
  question,
  description,
  count,
  open,
  onToggle,
}: {
  question: string;
  description?: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="sticky top-0 z-10 flex min-h-10 w-full items-center gap-2 bg-muted px-4 text-left text-xs font-semibold text-foreground"
    >
      <Icon size={14} className="shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-sm font-semibold">{question}</span>
        {description && (
          <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      <span className="shrink-0 rounded-badge bg-card px-2 py-0.5 tabular-nums text-foreground">
        {count} {count === 1 ? 'review' : 'reviews'}
      </span>
    </button>
  );
}

/** One case: thumbnail, name, one short line. Detail and evidence live in the panel. */
export function ReviewListRow({
  item,
  active,
  onSelect,
  detail,
  disabled = false,
}: {
  item: ReviewItem;
  active: boolean;
  onSelect: () => void;
  /** Optional short reason (news gate reason); replaces the type label when present. */
  detail?: string;
  disabled?: boolean;
}) {
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  const age = reviewAge(item.created_at);
  const image = reviewImage(item);
  const proposal = item.meta?.proposed_value as Record<string, unknown> | null;
  const isGroup = item.queue_type === 'review-group';
  const field =
    typeof item.meta?.field === 'string'
      ? item.meta.field
      : typeof proposal?.field === 'string'
        ? proposal.field
        : null;
  const locale =
    typeof item.meta?.locale === 'string'
      ? item.meta.locale
      : typeof proposal?.locale === 'string'
        ? proposal.locale
        : null;
  const target = isGroup
    ? ''
    : [field?.replace(/[_-]+/g, ' '), locale?.toUpperCase()].filter(Boolean).join(' · ');
  const descriptionId = `review-question-${item.queue_type}-${item.id}`;
  const state = item.meta?.review_case as
    { stage?: string; outcome?: { reason?: string } } | undefined;
  const blocker = state?.stage === 'blocked' ? state.outcome?.reason : undefined;
  return (
    <button
      type="button"
      ref={row}
      aria-current={active ? 'true' : undefined}
      aria-describedby={!target ? descriptionId : undefined}
      aria-label={`${item.title}, ${reviewTypeLabel(item)}${target ? `, ${target}` : ''}${item.overdue ? ', overdue' : ''}`}
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        'flex min-h-12 w-full items-center gap-2 border-b border-border px-4 py-1.5 text-left',
        active ? 'bg-foreground text-background' : 'hover:bg-muted/60',
      )}
    >
      {image && <ReviewThumb src={image} name={item.title} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.title}</span>
        <span
          className={cn(
            'block truncate text-xs',
            active ? 'text-background/80' : 'text-muted-foreground',
          )}
        >
          <span id={descriptionId}>
            {isGroup
              ? `${reviewQuestion(item)} · ${item.subtitle}`
              : (detail ?? (target || reviewQuestion(item)))}
          </span>
          {item.overdue && ' · overdue'}
        </span>
        {active && blocker && (
          <span
            className={cn(
              'block truncate text-xs',
              active ? 'text-background/80' : 'text-muted-foreground',
            )}
            title={reviewBlockerAction(blocker)}
          >
            {reviewBlockerAction(blocker)}
          </span>
        )}
      </span>
      {age && (
        <span
          className={cn(
            'shrink-0 self-start pt-0.5 text-xs tabular-nums',
            active ? 'text-background/80' : 'text-muted-foreground',
          )}
        >
          {age}
        </span>
      )}
    </button>
  );
}
