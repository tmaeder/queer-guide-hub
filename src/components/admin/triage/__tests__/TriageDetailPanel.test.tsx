/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { useEntityDataMock, useStagingDataMock, useUpdateStagingReviewFieldsMock } = vi.hoisted(
  () => ({
    useEntityDataMock: vi.fn(),
    useStagingDataMock: vi.fn(),
    useUpdateStagingReviewFieldsMock: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  }),
);

vi.mock('@/hooks/useTriageDetail', () => ({
  useEntityData: useEntityDataMock,
  useStagingData: useStagingDataMock,
  useUpdateStagingReviewFields: useUpdateStagingReviewFieldsMock,
}));
vi.mock('@/hooks/useTriageSourceCapabilities', () => ({
  useTriageSourceCapabilities: () => ({
    externalConsoleFor: (queue: string) => (queue === 'org-link-review' ? '/admin/quality' : null),
    externalConsoleNoteFor: () => undefined,
    loading: false,
  }),
}));
vi.mock('../EntityPreviewCard', () => ({
  EntityPreviewCard: () => <div data-testid="entity-preview" />,
}));
vi.mock('../StagingPreview', () => ({
  StagingPreview: ({ onDirtyChange }: { onDirtyChange: (count: number) => void }) => (
    <>
      <button onClick={() => onDirtyChange(1)}>Edit staged field</button>
      <button onClick={() => onDirtyChange(0)}>Undo staged edit</button>
    </>
  ),
}));
vi.mock('../FieldDiffView', () => ({
  FieldDiffView: () => <div data-testid="diff" />,
  computeFieldDiffs: () => [],
}));
vi.mock('../DedupFieldMerge', () => ({
  DedupFieldMerge: ({ onReadyChange }: { onReadyChange?: (ready: boolean) => void }) => (
    <div data-testid="merge-fields">
      <button onClick={() => onReadyChange?.(true)}>Load merge fields</button>
      <button onClick={() => onReadyChange?.(false)}>Fail merge refresh</button>
    </div>
  ),
}));
vi.mock('../ActionBar', () => ({
  ActionBar: ({ disabledActions = [] }: { disabledActions?: string[] }) => (
    <div data-testid="actions">
      <button disabled={disabledActions.includes('approve')}>Approve</button>
      <button>Reject</button>
    </div>
  ),
}));

import { TriageDetailPanel } from '../TriageDetailPanel';

const item = {
  id: 'i1',
  queue_type: 'staging',
  content_type: 'venues',
  title: 'Pride Bar',
  subtitle: 'sub line',
  confidence_score: 0.85,
  created_at: '2026-05-15T00:00:00Z',
  source: 'scraper',
  reporter_id: null,
  has_diff: false,
  meta: { city: 'Berlin' },
} as never;

beforeEach(() => {
  useEntityDataMock.mockReset();
  useStagingDataMock.mockReset();
});

describe('TriageDetailPanel', () => {
  it('reports unsaved staging edits to keep queue selection locked and releases it on unmount', () => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false });
    useStagingDataMock.mockReturnValue({
      data: { normalized_data: { name: 'Pride Bar' } },
      isLoading: false,
    });
    const editing = vi.fn();
    const { unmount } = render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
        onEditingChange={editing}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit staged field' }));
    expect(editing).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo staged edit' }));
    expect(editing).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Edit staged field' }));
    unmount();
    expect(editing).toHaveBeenLastCalledWith(false);
  });
  it('keeps publication disabled when the live record is missing', () => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false, expectedRecord: true });
    useStagingDataMock.mockReturnValue({ data: null });
    render(
      <TriageDetailPanel
        item={{ ...(item as object), queue_type: 'content', entity_table: 'guides' } as never}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the current preview');
  });
  it('renders header + actionbar + entity preview', () => {
    useEntityDataMock.mockReturnValue({ data: { name: 'X' }, isLoading: false });
    useStagingDataMock.mockReturnValue({ data: null });
    render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Pride Bar' })).toBeInTheDocument();
    expect(screen.getByTestId('entity-preview')).toBeInTheDocument();
    expect(screen.getByTestId('actions')).toBeInTheDocument();
  });

  it('shows loading spinner while entity loads', () => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: true });
    useStagingDataMock.mockReturnValue({ data: null, isLoading: true });
    const { container } = render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    // The working indicator is the track loop, not a rotating icon — the
    // design system replaced every spinner with it. Asserting the class
    // keeps the test's intent (a loading state is shown) rather than
    // pinning it to the old implementation.
    expect(container.querySelector('.track-loader')).toBeInTheDocument();
  });

  it('shows load failures and keeps approval disabled until preview reload succeeds', () => {
    const reload = vi.fn();
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false });
    useStagingDataMock.mockReturnValue({
      data: null,
      error: new Error('Unavailable'),
      refetch: reload,
    });
    render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the current preview');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reload preview' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows confidence percentage', () => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false });
    useStagingDataMock.mockReturnValue({ data: null });
    render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    expect(screen.getByText(/Confidence: 85%/)).toBeInTheDocument();
  });

  it('renders meta entries under Technical details', () => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false });
    useStagingDataMock.mockReturnValue({ data: null });
    render(
      <TriageDetailPanel
        item={item}
        answers={{}}
        onAnswersChange={vi.fn()}
        onAction={vi.fn()}
        isActionLoading={false}
      />,
    );
    expect(screen.getByText('Technical details')).toBeInTheDocument();
    expect(screen.getByText('City')).toBeInTheDocument();
    expect(screen.getByText('Berlin')).toBeInTheDocument();
  });
});

/**
 * triage_action has no 'org-link-review' branch — it raises
 * `unknown queue_type`. The panel must not offer actions it cannot perform.
 */
describe('TriageDetailPanel — queues decided in an external console', () => {
  const orgLinkItem = { ...(item as object), queue_type: 'org-link-review' } as never;

  beforeEach(() => {
    useEntityDataMock.mockReturnValue({ data: null, isLoading: false });
    useStagingDataMock.mockReturnValue({ data: null });
  });

  it('replaces the action bar with a deep link to the Quality hub', () => {
    render(
      <MemoryRouter>
        <TriageDetailPanel
          item={orgLinkItem}
          answers={{}}
          onAnswersChange={vi.fn()}
          onAction={vi.fn()}
          isActionLoading={false}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('actions')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open decision console/i })).toHaveAttribute(
      'href',
      '/admin/quality',
    );
  });

  it('keeps the action bar for dedup-review, which triage_action does handle', () => {
    const dedupItem = { ...(item as object), queue_type: 'dedup-review' } as never;
    render(
      <MemoryRouter>
        <TriageDetailPanel
          item={dedupItem}
          answers={{}}
          onAnswersChange={vi.fn()}
          onAction={vi.fn()}
          isActionLoading={false}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('actions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Load merge fields' }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Fail merge refresh' }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
