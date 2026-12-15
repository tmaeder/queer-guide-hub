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
        'flex shrink-0 flex-col gap-2 border-t border-border bg-muted px-4 py-2 md:px-6',
        className,
      )}
    >
      {guidance && <p className="text-xs text-muted-foreground">{guidance.approve}</p>}
      {guidance?.unsavedWarning && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {guidance.unsavedWarning}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">
          Add note (optional)
        </summary>
        <div className="mt-2 flex items-center gap-2">
          <div className="shrink-0 empty:hidden">
            <CannedResponsePicker value={cannedSlug} onSelect={handleCannedSelect} />
          </div>
          <Textarea
            value={notes}
            onChange={(e) => {
              onAnswersChange({ notes: e.target.value, cannedSlug: '' });
            }}
            placeholder="Note (optional)"
            aria-label="Review notes"
            className="h-10 min-h-10 resize-none py-2 text-sm "
          />
        </div>
      </details>
      <div className="flex items-center gap-2">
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
        {/* Reject, then the primary action last: the thumb-side slot on a phone.
        No Flag button: triage_action implemented 'flag' in none of its queue branches
        (99991791361273 makes the RPC refuse the string). */}
        <div className="grid flex-1 grid-cols-2 gap-2">
          <Button
            variant="outline"
            data-triage-action="reject"
            data-review-action="reject"
            onClick={() => handleAction('reject')}
            disabled={isLoading || blocked('reject')}
            className="min-h-10 min-w-0 whitespace-normal px-2"
          >
            <X className="mr-1 size-4" />
            {guidance?.rejectLabel ?? 'Reject'}
          </Button>
          <Button
            data-triage-action="approve"
            data-review-action="approve"
            onClick={() => handleAction('approve')}
            disabled={isLoading || blocked('approve')}
            className="min-h-10 min-w-0 whitespace-normal px-2"
          >
            <Check className="mr-1 hidden size-4 sm:inline" />
            {guidance?.approveLabel ?? 'Approve'}
          </Button>
        </div>
      </div>
    </div>
  );
}
