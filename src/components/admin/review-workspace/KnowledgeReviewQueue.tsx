import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useKnowledgeReviewIndex } from '@/hooks/knowledge/useKnowledgeReviewIndex';
import { useKnowledgeEditorialActions } from '@/hooks/knowledge/useKnowledgeEditorial';
import { knowledgeReviewState, pendingKnowledgeReview } from '@/lib/knowledge/reviewIntegration';
import { KnowledgeBatchReview } from '@/components/cms/editor/KnowledgeProposalEditor';
import { KnowledgeEditorialPanel } from '@/components/cms/editor/KnowledgeEditorialPanel';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TrackLoader } from '@/components/transit/TrackLoader';

export function KnowledgeReviewQueueLink() {
  const { isAdmin, isModerator } = useAdminRoles();
  const query = useKnowledgeReviewIndex(isAdmin || isModerator);
  if (!isAdmin && !isModerator) return null;
  const pending = query.data?.items.filter(pendingKnowledgeReview).length;
  return (
    <Link
      to="/admin?queue=knowledge-editorial"
      className="inline-flex min-h-10 items-center underline underline-offset-4"
    >
      Knowledge drafts{pending !== undefined ? ` (${pending} pending)` : ''}
    </Link>
  );
}

export function KnowledgeReviewQueue() {
  const { isAdmin, isModerator, loading } = useAdminRoles();
  const query = useKnowledgeReviewIndex(isAdmin || isModerator);
  const mutations = useKnowledgeEditorialActions();
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState('');
  const [openedEntries, setOpenedEntries] = useState<Set<string>>(() => new Set());
  const selectedEntry = params.get('selected');
  const search = params.get('q') ?? '';
  const filter = params.get('status') ?? 'pending';
  const busy = mutations.action.isPending;
  async function run(action: string, id: string, payload: Record<string, unknown> = {}) {
    setMessage('');
    try {
      await mutations.action.mutateAsync({ action, id, payload });
      setMessage(`${action} completed.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Editorial action failed.');
    }
  }
  if (loading || query.isLoading)
    return <TrackLoader size={22} label="Loading knowledge reviews" />;
  if (!isAdmin && !isModerator)
    return <p role="alert">Editorial review requires a moderator or administrator.</p>;
  const all = query.data?.items ?? [];
  const pending = all.filter(pendingKnowledgeReview);
  const items = all.filter(
    (item) =>
      (filter === 'all' ||
        (filter === 'approved'
          ? item.proposal?.status === 'approved'
          : pendingKnowledgeReview(item))) &&
      item.entry.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <div className="h-full space-y-6 overflow-y-auto px-4 py-4 md:px-6">
      <AdminPageHeader
        title="Knowledge reviews"
        subtitle="Review staged text, sources and visual rights here. Open a draft to compare and decide."
      />
      <Link to="/admin" className="inline-flex min-h-10 items-center underline underline-offset-4">
        All review types
      </Link>
      {query.error ? (
        <div role="alert">
          <p>Could not load knowledge reviews.</p>
          <Button onClick={() => void query.refetch()}>Retry</Button>
        </div>
      ) : (
        <>
          <p className="text-sm">
            {pending.length} pending ·{' '}
            {all.filter((item) => item.proposal?.status === 'approved').length} approved · Approval
            and publication are separate actions.
          </p>
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label htmlFor="knowledge-review-search" className="min-w-0 space-y-2">
              Search knowledge reviews
              <Input
                id="knowledge-review-search"
                value={search}
                onChange={(event) =>
                  setParams(
                    (p) => {
                      p.set('q', event.target.value);
                      return p;
                    },
                    { replace: true },
                  )
                }
              />
            </label>
            <label className="space-y-2">
              Show drafts
              <select
                className="block min-h-11 w-full rounded-element border border-input bg-background px-4"
                value={filter}
                onChange={(event) =>
                  setParams((p) => {
                    p.set('status', event.target.value);
                    return p;
                  })
                }
              >
                <option value="pending">Pending review</option>
                <option value="approved">Approved</option>
                <option value="all">All drafts</option>
              </select>
            </label>
            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              Refresh reviews
            </Button>
          </div>
          <ul aria-label="Knowledge draft decisions" className="divide-y divide-border-hairline">
            {items.map((item) => {
              const state = knowledgeReviewState(item);
              return (
                <li key={item.entry.id} className="flex flex-col gap-4 py-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                      <p className="font-bold">{item.entry.name}</p>
                      <p className="text-sm">{state.label}</p>
                      {state.detail && (
                        <p className="max-w-prose break-words text-sm text-muted-foreground">
                          {state.detail}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="outline"
                      className="h-auto w-full whitespace-normal [overflow-wrap:anywhere] sm:w-auto sm:max-w-[45%] sm:shrink-0"
                      disabled={busy}
                      aria-expanded={selectedEntry === item.entry.id}
                      aria-controls={`knowledge-review-${item.entry.id}`}
                      onClick={() => {
                        setOpenedEntries((old) => new Set(old).add(item.entry.id));
                        setParams(
                          (current) => {
                            const next = new URLSearchParams(current);
                            if (selectedEntry === item.entry.id) next.delete('selected');
                            else next.set('selected', item.entry.id);
                            return next;
                          },
                          { replace: true },
                        );
                      }}
                    >
                      Review {item.entry.name}
                    </Button>
                  </div>
                  {(openedEntries.has(item.entry.id) || selectedEntry === item.entry.id) && (
                    <div
                      id={`knowledge-review-${item.entry.id}`}
                      hidden={selectedEntry !== item.entry.id}
                      className="min-w-0 rounded-element border border-border p-4"
                    >
                      <KnowledgeEditorialPanel
                        kind={item.entry.entity_type}
                        entityId={item.entry.entity_id}
                        embedded
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {!items.length && (
            <p className="py-6 text-muted-foreground">No drafts match this view.</p>
          )}
          {query.data?.batches.map((batch) => (
            <section key={batch.id} className="border-t border-border-hairline pt-4">
              <h2 className="font-bold">{batch.name}</h2>
              <p className="mt-2 text-sm">
                Automatic publication {batch.automatic_enabled ? 'on' : 'off'} ·{' '}
                {batch.accepted_at ? 'Pilot accepted' : 'Pilot not accepted'}
              </p>
              <KnowledgeBatchReview batch={batch} busy={busy} run={run} />
              <Button
                className="mt-4"
                variant="outline"
                disabled={busy || !batch.accepted_at || Boolean(batch.paused_reason)}
                onClick={() =>
                  void run('automation', batch.id, { enabled: !batch.automatic_enabled })
                }
              >
                {batch.automatic_enabled ? 'Pause automation' : 'Enable automation'}
              </Button>
            </section>
          ))}
          {message && <p role="status">{message}</p>}
        </>
      )}
    </div>
  );
}
