import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import type { ReviewItem } from '@/hooks/useAdminReview';
import type { RepairGuidance } from './repairGuidance';

/** "What to do" for a repair finding: the problem, the checks, then edit. */
export function RepairSteps({ item, guidance }: { item: ReviewItem; guidance: RepairGuidance }) {
  const { openEditor } = useAdminShell();
  return (
    <section aria-label="What to do" className="mb-4 space-y-2 rounded-container bg-muted/40 p-4">
      <h3 className="text-sm font-semibold">What to do</h3>
      <p>{guidance.problem}</p>
      <ol className="list-decimal space-y-1 pl-6">
        {guidance.checks.map((check) => (
          <li key={check}>{check}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 pt-1">
        {item.entity_id && item.entity_table && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditor(item.entity_table!, item.entity_id!)}
          >
            Edit event
          </Button>
        )}
        {guidance.link && <OpenItemButton link={guidance.link} />}
      </div>
      <p className="text-xs text-muted-foreground">{guidance.done}</p>
    </section>
  );
}

/** Opens another review item in this workspace (e.g. the duplicate pair to decide first). */
function OpenItemButton({ link }: { link: NonNullable<RepairGuidance['link']> }) {
  const [, setParams] = useSearchParams();
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        setParams((current) => {
          const next = new URLSearchParams(current);
          next.set('selected', link.selected);
          return next;
        })
      }
    >
      {link.label}
    </Button>
  );
}
