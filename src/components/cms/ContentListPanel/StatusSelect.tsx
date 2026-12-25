/**
 * The row's selection control and its status in one round mark.
 *
 * Exceptions only: a live row is a plain empty circle, so what needs work
 * stands out. Every tone also has its own shape, because colour alone would
 * fail WCAG 1.4.1. The marks avoid an X and a tick on purpose: inside a
 * selection control both read as "selected".
 */
import { useId } from 'react';
import { AdminSelectionCheckbox } from '@/components/admin/primitives/AdminSelectionCheckbox';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { RowStatus } from './types';

export function StatusSelect({
  title,
  status,
  checked,
  onToggle,
}: {
  title: string;
  status: RowStatus;
  checked: boolean;
  onToggle: () => void;
}) {
  const descriptionId = useId();
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="relative inline-flex">
            <AdminSelectionCheckbox
              // The name stays "Select <title>"; the status is the description.
              aria-label={`Select ${title}`}
              aria-describedby={descriptionId}
              checked={checked}
              onCheckedChange={onToggle}
              className="rounded-full"
            />
            <span id={descriptionId} className="sr-only">
              {status.label}
            </span>
            {!checked && (
              <span aria-hidden="true" className="status-mark" data-status-tone={status.tone} />
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">{status.label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
