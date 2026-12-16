vi.mock('@/hooks/knowledge/useKnowledgeDiagramApproval', () => ({
  useKnowledgeDiagramApproval: () => ({ data: [], isError: false }),
}));
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, it, expect, vi } from 'vitest';
const { useQueue } = vi.hoisted(() => ({ useQueue: vi.fn() }));
vi.mock('@/hooks/knowledge/useKnowledgeEditorial', () => ({
  useKnowledgeEditorial: useQueue,
  usePublicKnowledgeEditorial: () => ({ data: [] }),
}));
import { KnowledgeEditorialPanel } from '../KnowledgeEditorialPanel';
import { KnowledgeBatchReview } from '../KnowledgeProposalEditor';
import { REQUIRED_CHECKS, EDITORIAL_DIMENSIONS } from '@/lib/knowledge/editorial';
const entry = {
  id: 'entry-1',
  batch_id: 'batch-1',
  entity_type: 'unified_tags',
  entity_id: 'entity-1',
  name: 'Chosen Family',
  slug: 'chosen-family',
  pilot_group: 'relationships',
  reader_question: 'Who belongs in a chosen family?',
  format: 'explainer',
  source_urls: [],
  visual_ids: [],
};
const proposal = {
  id: 'proposal-1',
  entry_id: 'entry-1',
  base_hash: 'base',
  base_snapshot: { description: 'Original summary', long_description: 'Original body' },
  patch: {
    description: 'Draft summary',
    long_description: '<h2>Care and belonging</h2><p>Draft body.</p>',
  },
  sources: [],
  status: 'draft',
  checks: {},
  rubric: {},
  updated_at: '2026-11-27T18:00:00Z',
};
const mutate = vi.fn();
function show() {
  return render(
    <MemoryRouter initialEntries={['/admin/knowledge-editorial?entry=entry-1']}>
      <KnowledgeEditorialPanel kind="unified_tags" entityId="entity-1" />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mutate.mockResolvedValue({ ok: true });
  useQueue.mockReturnValue({
    data: { entries: [entry], proposals: [proposal], batches: [], events: [] },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    action: { mutateAsync: mutate, isPending: false },
    worker: { mutateAsync: vi.fn(), isPending: false },
  });
});
describe('knowledge review publication controls', () => {
  it('approves specialist review on decision click without a checkbox or note', async () => {
    useQueue.mockReturnValueOnce({
      ...useQueue(),
      data: {
        entries: [entry],
        proposals: [
          {
            ...proposal,
            status: 'review',
            checked_at: new Date().toISOString(),
            checks: Object.fromEntries(REQUIRED_CHECKS.map((key) => [key, true])),
            rubric: Object.fromEntries(EDITORIAL_DIMENSIONS.map((key) => [key, 4])),
          },
        ],
        batches: [],
        events: [],
      },
    });
    show();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Review note')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Specialist review for health and safety'));
    fireEvent.change(screen.getByLabelText('Reviewer name'), { target: { value: 'Dr Example' } });
    fireEvent.change(screen.getByLabelText('Relevant qualification or role'), {
      target: { value: 'Clinician' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve draft' }));
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({
        action: 'approve',
        id: 'proposal-1',
        payload: {
          specialist_name: 'Dr Example',
          specialist_qualification: 'Clinician',
          specialist_attested: true,
        },
      }),
    );
  });

  it('records batch review confirmations through explicit actions', () => {
    const run = vi.fn().mockResolvedValue(undefined);
    render(
      <KnowledgeBatchReview
        batch={{ id: 'batch', name: 'Pilot', automatic_enabled: false, reader_test: {} }}
        busy={false}
        run={run}
      />,
    );
    fireEvent.click(screen.getByText('Pilot acceptance and automation review'));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept completed pilot' }));
    expect(run).toHaveBeenCalledWith('accept_batch', 'batch', {
      figures_reviewed: true,
      mobile_accessibility_passed: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record audit' }));
    expect(run).toHaveBeenCalledWith('audit_first_twenty', 'batch', { all_twenty_reviewed: true });
  });

  it('prevents publication of an unchecked draft', () => {
    show();
    expect(screen.getByRole('button', { name: 'Approve draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Publish approved draft' })).toBeDisabled();
  });
  it('requires saving edits before validation and retains the optimistic version', async () => {
    show();
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Edited summary' } });
    expect(screen.getByRole('button', { name: 'Check evidence and writing' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'save',
          id: 'proposal-1',
          payload: expect.objectContaining({
            expected_updated_at: proposal.updated_at,
            patch: expect.objectContaining({ description: 'Edited summary' }),
          }),
        }),
      ),
    );
  });
  it('previews semantic HTML and strips script content', () => {
    useQueue.mockReturnValueOnce({
      ...useQueue(),
      data: {
        entries: [entry],
        proposals: [
          {
            ...proposal,
            patch: {
              ...proposal.patch,
              long_description:
                '<h2>Care and belonging</h2><script>window.BAD=true</script><p>Body</p>',
            },
          },
        ],
        batches: [],
        events: [],
      },
    });
    const { container } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Preview and compare' }));
    expect(screen.getByRole('heading', { name: 'Care and belonging' })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });
  it('shows a failed publication without claiming success', async () => {
    mutate.mockRejectedValue(new Error('Live content changed; regenerate.'));
    useQueue.mockReturnValueOnce({
      ...useQueue(),
      data: {
        entries: [entry],
        proposals: [{ ...proposal, status: 'approved' }],
        batches: [],
        events: [],
      },
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Publish approved draft' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Live content changed; regenerate.',
    );
  });
});
