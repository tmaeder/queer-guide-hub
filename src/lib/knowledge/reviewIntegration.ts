import { proposalProblems, type KnowledgeEntry, type KnowledgeProposal } from './editorial';

export type KnowledgeReviewEntry = Pick<
  KnowledgeEntry,
  'id' | 'batch_id' | 'entity_type' | 'entity_id' | 'name' | 'pilot_group'
>;
export type KnowledgeReviewProposal = Pick<
  KnowledgeProposal,
  'id' | 'entry_id' | 'status' | 'checks' | 'rubric' | 'checked_at' | 'published_at' | 'updated_at'
>;
export interface KnowledgeReviewItem {
  entry: KnowledgeReviewEntry;
  proposal?: KnowledgeReviewProposal;
  workerError?: string;
}

export function knowledgeEditorPath(entry: Pick<KnowledgeEntry, 'entity_type' | 'entity_id'>) {
  return `/admin/content/${entry.entity_type}?edit=${encodeURIComponent(entry.entity_id)}&editorTab=editorial`;
}

export function knowledgeReviewState({ entry, proposal, workerError }: KnowledgeReviewItem) {
  if (proposal?.status === 'published') return { label: 'Published', detail: '' };
  if (proposal?.status === 'approved') return { label: 'Approved · unpublished', detail: '' };
  if (proposal?.status === 'rejected' || proposal?.status === 'superseded')
    return { label: proposal.status === 'rejected' ? 'Rejected' : 'Superseded', detail: '' };
  if (entry.pilot_group === 'health')
    return {
      label: 'Specialist review pending',
      detail: 'A qualified specialist must review this draft and its sources.',
    };
  if (workerError) return { label: 'Validation blocked', detail: workerError };
  if (proposal?.status === 'review') {
    const problems = proposalProblems(proposal as KnowledgeProposal);
    return {
      label: problems.length ? 'Checks need attention' : 'Ready for approval',
      detail: problems.join('; '),
    };
  }
  return {
    label: 'Needs validation',
    detail: proposal ? 'Evidence and writing checks are pending.' : 'No draft has been started.',
  };
}

export function pendingKnowledgeReview(item: KnowledgeReviewItem) {
  return !item.proposal || ['research', 'draft', 'review'].includes(item.proposal.status);
}
