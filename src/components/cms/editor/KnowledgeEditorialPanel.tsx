import { useState } from 'react';
import { Link } from 'react-router';
import { useKnowledgeEditorial } from '@/hooks/knowledge/useKnowledgeEditorial';
import { editorialPath, type KnowledgeKind } from '@/lib/knowledge/editorial';
import { knowledgeReviewState } from '@/lib/knowledge/reviewIntegration';
import { KnowledgeProposalEditor } from './KnowledgeProposalEditor';
import { Button } from '@/components/ui/button';
import { TrackLoader } from '@/components/transit/TrackLoader';

export function KnowledgeEditorialPanel({
  kind,
  entityId,
  embedded = false,
}: {
  kind: KnowledgeKind;
  entityId: string;
  embedded?: boolean;
}) {
  const query = useKnowledgeEditorial({ kind, entityId });
  const [message, setMessage] = useState('');
  const entry = query.data?.entries[0];
  const proposal = query.data?.proposals[0];
  const batch = query.data?.batches[0];
  const busy = query.action.isPending || query.worker.isPending;
  const error = query.data?.events.find(
    (event) =>
      event.proposal_id === proposal?.id &&
      (!proposal.checked_at || Date.parse(event.created_at) > Date.parse(proposal.checked_at)),
  );
  async function run(action: string, id: string, payload: Record<string, unknown> = {}) {
    setMessage('');
    try {
      await query.action.mutateAsync({ action, id, payload });
      setMessage(`${action} completed.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Editorial action failed.');
    }
  }
  if (query.isLoading) return <TrackLoader size={22} label="Loading editorial review" />;
  if (query.error)
    return (
      <div role="alert">
        <p>Could not load editorial review. Your live content has not changed.</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </div>
    );
  if (!entry)
    return (
      <p className="text-sm text-muted-foreground">
        This record has no staged editorial draft. Its content fields remain available in the other
        tabs.
      </p>
    );
  const review = knowledgeReviewState({ entry, proposal, workerError: error?.detail.reason });
  return (
    <section aria-label="Editorial review" className="space-y-6">
      <header className="space-y-2 border-b border-border-hairline pb-4">
        <h2 className="text-headline font-bold">Editorial review</h2>
        <p>{review.label}</p>
        <p className="text-sm text-muted-foreground">
          Private draft. Saving or approving here does not publish the text.
        </p>
        <p className="text-sm">
          {batch?.name} · Automatic publication {batch?.automatic_enabled ? 'on' : 'off'}
        </p>
        <p>{entry.reader_question}</p>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link to={editorialPath(entry)} className="underline">
            View current public entry
          </Link>
          {!embedded && (
            <Link to="/admin?queue=knowledge-editorial" className="underline">
              All knowledge reviews
            </Link>
          )}
        </div>
      </header>
      {review.detail && (
        <p role={error ? 'alert' : undefined} className="text-sm">
          {review.detail}
        </p>
      )}
      {proposal ? (
        <KnowledgeProposalEditor
          key={`${proposal.id}:${proposal.status}:${proposal.checked_at}:${proposal.updated_at}`}
          entry={entry}
          proposal={proposal}
          busy={busy}
          run={run}
          worker={async (action) => {
            setMessage('');
            try {
              await query.worker.mutateAsync({ action, id: proposal.id });
              setMessage(`${action} completed.`);
            } catch (error) {
              setMessage(error instanceof Error ? error.message : 'Validation failed.');
            }
          }}
        />
      ) : (
        <Button disabled={busy} onClick={() => void run('create', entry.id).catch(() => {})}>
          Start draft
        </Button>
      )}
      {message && (
        <p role="status" className="border-t border-border-hairline pt-4">
          {message}
        </p>
      )}
    </section>
  );
}
