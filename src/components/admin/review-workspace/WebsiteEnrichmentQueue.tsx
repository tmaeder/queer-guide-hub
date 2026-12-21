import { useWebsiteEnrichmentReview } from '@/hooks/useWebsiteEnrichmentReview';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';

export function WebsiteEnrichmentQueue() {
  const { selected, setSelected, results, decision } = useWebsiteEnrichmentReview();
  const disabled = selected.length === 0 || decision.isPending;

  return (
    <section>
      <AdminPageHeader
        title="Website enrichment"
        subtitle="Review evidence collected from first-party websites. Approval fills missing fields."
        actions={
          <Button asChild variant="outline">
            <Link to="/admin">Back to Review queue</Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => decision.mutate(true)}>
          Approve selected ({selected.length})
        </Button>
        <Button disabled={disabled} variant="outline" onClick={() => decision.mutate(false)}>
          Reject selected
        </Button>
      </div>
      {results.isPending && <p role="status">Loading suggestions…</p>}
      {results.isError && <p role="alert">Could not load suggestions.</p>}
      {results.data?.length === 0 && <p>No pending suggestions.</p>}
      <ul className="divide-y">
        {results.data?.map((row) => (
          <li className="flex gap-4 py-4" key={row.id}>
            <Checkbox
              id={row.id}
              checked={selected.includes(row.id)}
              disabled={decision.isPending}
              onCheckedChange={(checked) =>
                setSelected((previous) =>
                  checked === true ? [...previous, row.id] : previous.filter((id) => id !== row.id),
                )
              }
            />
            <label htmlFor={row.id} className="min-w-0 break-words text-sm">
              <span className="block font-medium">
                {row.field} ·{' '}
                {typeof row.value === 'string' ? row.value : JSON.stringify(row.value)}
              </span>
              <span className="block text-muted-foreground">
                {row.record_type} · {row.record_id} · {row.method} ·{' '}
                {Math.round(row.confidence * 100)}%
              </span>
              <span className="block text-muted-foreground">{row.source_url}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
