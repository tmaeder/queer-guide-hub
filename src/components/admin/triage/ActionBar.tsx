import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';
import { Check, X, SkipForward } from '@/components/icons';
import { CannedResponsePicker } from './CannedResponsePicker';
import type { TriageDecisionGuidance } from './triageDecisionGuidance';
import type { TriageAction, TriageAnswers } from './resolveDecision';

interface ActionBarProps {
  notes: string;
  cannedSlug: string;
  onAnswersChange: (patch: Partial<TriageAnswers>) => void;
  onAction: (action: TriageAction) => void;
  isLoading: boolean;
  /**
   * Actions to render but refuse. Used by dedup-review's namesake gate: approve is
   * withheld until the reviewer confirms, while reject and skip stay live — the
   * whole point of the flag is that "these are two different people" should be the
   * easy answer, and disabling the entire bar would make it the hardest.
   */
  disabledActions?: ReadonlyArray<TriageAction>;
  guidance?: TriageDecisionGuidance;
  className?: string;
}

export function ActionBar({
  notes,
  cannedSlug,
  onAnswersChange,
  onAction,
  isLoading,
  disabledActions = [],
  guidance,
  className,
}: ActionBarProps) {
  const blocked = (a: TriageAction) => disabledActions.includes(a);

  function handleCannedSelect(slug: string, template: string) {
    onAnswersChange({ cannedSlug: slug, notes: template });
  }

  function handleAction(action: TriageAction) {
    onAction(action);
  }

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-2 border-t border-border bg-background px-4 py-2',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        {guidance ? (
          <section aria-labelledby="decision-outcome-heading" className="min-w-0 flex-1">
            <h3 id="decision-outcome-heading" className="sr-only">
              What happens next
            </h3>
            <dl className="space-y-0.5 text-xs text-muted-foreground">
              <div className="line-clamp-2">
                <dt className="inline font-semibold text-foreground">If you approve: </dt>
                <dd className="inline">{guidance.approve.split(/(?<=\.)\s/)[0]}</dd>
              </div>
              <div className="line-clamp-2">
                <dt className="inline font-semibold text-foreground">If you don’t: </dt>
                <dd className="inline">{guidance.reject.split(/(?<=\.)\s/)[0]}</dd>
              </div>
            </dl>
            {guidance.unsavedWarning && (
              <p role="alert" className="mt-1 text-xs font-medium text-destructive">
                {guidance.unsavedWarning}
              </p>
            )}
          </section>
        ) : (
          <span className="flex-1" />
        )}
        <Button
          variant="ghost"
          size="sm"
          data-triage-action="skip"
          onClick={() => handleAction('skip')}
          disabled={isLoading || blocked('skip')}
          className="min-h-10 shrink-0"
        >
          <SkipForward className="mr-1 size-3.5" />
          Skip
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <div className="shrink-0">
          <CannedResponsePicker value={cannedSlug} onSelect={handleCannedSelect} />
        </div>
        <Textarea
          value={notes}
          onChange={(e) => {
            onAnswersChange({ notes: e.target.value, cannedSlug: '' });
          }}
          placeholder="Note (optional)"
          aria-label="Review notes"
          className="h-10 min-h-10 resize-none py-2 text-sm focus:h-20"
        />
      </div>
      {/* Reject, then the primary action last: the thumb-side slot on a phone.
        No Flag button: triage_action implemented 'flag' in none of its queue branches
        (99991791361273 makes the RPC refuse the string). */}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          data-triage-action="reject"
          data-review-action="reject"
          onClick={() => handleAction('reject')}
          disabled={isLoading || blocked('reject')}
          className="min-h-10 min-w-0 px-2"
        >
          <X className="mr-1 size-4" />
          {guidance?.rejectLabel ?? 'Reject'}
        </Button>
        <Button
          data-triage-action="approve"
          data-review-action="approve"
          onClick={() => handleAction('approve')}
          disabled={isLoading || blocked('approve')}
          className="min-h-10 min-w-0 px-2"
        >
          <Check className="mr-1 hidden size-4 sm:inline" />
          {guidance?.approveLabel ?? 'Approve'}
        </Button>
      </div>
    </div>
  );
}
