import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { ReviewDecision, ReviewItem } from '@/hooks/useAdminReview';
import type { NoVenueReason } from '@/hooks/useReviewOutcome';
import { useReviewContext } from '@/hooks/useReviewContext';
import { NO_VENUE_REASONS, reviewOutcomeOption, type OutcomeOption } from './reviewOutcomes';

interface Props {
  item: ReviewItem;
  busy: boolean;
  onDecision: (decision: ReviewDecision) => void;
}

/** One extra answer above the normal decision, closed until somebody needs it. */
export function ReviewOutcomeOption(props: Props) {
  const option = reviewOutcomeOption(props.item);
  return option ? <OutcomeForm {...props} option={option} /> : null;
}

function OutcomeForm({ item, busy, onDecision, option }: Props & { option: OutcomeOption }) {
  const context = useReviewContext(item, undefined, option.needsRecord);
  const updatedAt = context.data?.record?.updated_at;
  const version = typeof updatedAt === 'string' ? updatedAt : undefined;
  const target =
    option.outcome === 'image_rights_missing'
      ? { id: String(item.meta.original_item_id ?? item.id) }
      : { id: item.entity_id!, updated_at: version };
  return (
    <details className="shrink-0 border-b border-border px-4 py-2 text-sm md:px-6">
      <summary className="cursor-pointer font-medium">{option.label}</summary>
      <div className="space-y-2 py-2">
        <p>{option.consequence}</p>
        {option.needsRecord && context.isError && (
          <p role="alert">The current record could not be loaded. Refresh and try again.</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="min-h-10"
          disabled={busy || (option.needsRecord && (!version || context.isFetching))}
          onClick={() =>
            onDecision({
              item,
              action: 'reject',
              payload: { outcome: { outcome: option.outcome, targets: [target] } },
            })
          }
        >
          {busy ? 'Saving…' : option.save}
        </Button>
      </div>
    </details>
  );
}

/** "No fixed venue", for one event or for a whole bundle. A reason is required. */
export function NoFixedVenueOption({
  count = 1,
  busy,
  onSave,
}: {
  count?: number;
  busy: boolean;
  onSave: (reason: NoVenueReason) => void;
}) {
  const [reason, setReason] = useState<NoVenueReason | null>(null);
  return (
    <details className="border-t border-border pt-2 text-sm">
      <summary className="cursor-pointer font-medium">
        {count === 1 ? 'This event has' : 'These events have'} no fixed venue
      </summary>
      <fieldset disabled={busy} className="space-y-2 py-2">
        <legend className="sr-only">Why there is no fixed venue</legend>
        {NO_VENUE_REASONS.map(({ value, label }) => (
          <label key={value} className="flex min-h-8 cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="no-fixed-venue"
              aria-label={label}
              className="size-4 accent-current"
              checked={reason === value}
              onChange={() => setReason(value)}
            />
            {label}
          </label>
        ))}
        <p className="text-muted-foreground">
          No venue is linked and none is guessed. The event keeps the location text from its source.
          The question comes back when the source or the location text changes.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="min-h-10"
          disabled={busy || !reason || count === 0}
          onClick={() => reason && onSave(reason)}
        >
          {busy ? 'Saving…' : count === 1 ? 'Save without venue' : `Save ${count} without venue`}
        </Button>
      </fieldset>
    </details>
  );
}
