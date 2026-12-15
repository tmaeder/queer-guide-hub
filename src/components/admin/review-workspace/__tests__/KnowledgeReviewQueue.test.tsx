vi.mock('@/hooks/knowledge/useKnowledgeDiagramApproval', () => ({
  useKnowledgeDiagramApproval: () => ({ data: [], isError: false }),
}));
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const { index, action } = vi.hoisted(() => ({ index: vi.fn(), action: vi.fn() }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, isModerator: false, loading: false }),
}));
vi.mock('@/hooks/knowledge/useKnowledgeReviewIndex', () => ({ useKnowledgeReviewIndex: index }));
vi.mock('@/hooks/knowledge/useKnowledgeEditorial', () => ({
  useKnowledgeEditorialActions: () => ({ action: { mutateAsync: action, isPending: false } }),
}));
vi.mock('@/components/cms/editor/KnowledgeEditorialPanel', () => ({
  KnowledgeEditorialPanel: ({ entityId }: { entityId: string }) => (
    <label>
      Draft {entityId}
      <input aria-label={`Draft ${entityId}`} />
    </label>
  ),
}));
import { KnowledgeReviewQueue } from '../KnowledgeReviewQueue';
const entry = {
  id: 'e',
  batch_id: 'b',
  entity_type: 'unified_tags',
  entity_id: 'tag',
  name: 'Term',
  pilot_group: 'identity',
};
const proposal = {
  id: 'p',
  entry_id: 'e',
  status: 'draft',
  checks: {},
  rubric: {},
  updated_at: '',
};
beforeEach(() => {
  vi.clearAllMocks();
  index.mockReturnValue({
    data: {
      items: [
        { entry, proposal, workerError: 'Source exceeds 500 KB limit' },
        {
          entry: {
            ...entry,
            id: 'medical',
            entity_id: 'medical-tag',
            name: 'Medical term',
            pilot_group: 'health',
          },
          proposal: { ...proposal, id: 'medical-p' },
        },
        {
          entry: { ...entry, id: 'approved', entity_id: 'approved-tag', name: 'Approved term' },
          proposal: { ...proposal, id: 'approved-p', status: 'approved' },
        },
      ],
      batches: [
        {
          id: 'b',
          name: 'Private pilot',
          automatic_enabled: false,
          accepted_at: null,
          reader_test: {},
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
});
function show() {
  render(
    <MemoryRouter initialEntries={['/admin?queue=knowledge-editorial']}>
      <KnowledgeReviewQueue />
    </MemoryRouter>,
  );
}
describe('central knowledge review decisions', () => {
  it('reviews blocked and specialist drafts inside the queue without editor navigation', () => {
    show();
    expect(screen.getByText('Validation blocked')).toBeInTheDocument();
    expect(screen.getByText('Specialist review pending')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review Term' }));
    expect(screen.getByRole('textbox', { name: 'Draft tag' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Review Term' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review Approved term' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve draft' })).not.toBeInTheDocument();
  });
  it('keeps approved drafts discoverable without publishing or changing automation', () => {
    show();
    fireEvent.change(screen.getByRole('combobox', { name: 'Show drafts' }), {
      target: { value: 'approved' },
    });
    expect(screen.getByRole('button', { name: 'Review Approved term' })).toBeInTheDocument();
    expect(screen.getByText(/Automatic publication off/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enable automation' })).toBeDisabled();
    expect(action).not.toHaveBeenCalled();
  });
  it('preserves an unsaved draft when moving between inline reviews', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Review Term' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft tag' }), {
      target: { value: 'Unsaved correction' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review Medical term' }));
    expect(screen.getByRole('textbox', { name: 'Draft medical-tag' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Review Term' }));
    expect(screen.getByRole('textbox', { name: 'Draft tag' })).toHaveValue('Unsaved correction');
  });
});
