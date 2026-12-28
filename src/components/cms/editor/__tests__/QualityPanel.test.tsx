import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { QualityPanel } from '../QualityPanel';
import {
  decideQuality,
  loadQuality,
  runQuality,
  qualityPausedMessage,
  type SavedQuality,
} from '@/lib/cms/quality';

vi.mock('@/lib/cms/quality', async (original) => ({
  ...(await original<typeof import('@/lib/cms/quality')>()),
  loadQuality: vi.fn(),
  runQuality: vi.fn(),
  decideQuality: vi.fn(),
}));
const row: SavedQuality = {
  source_table: 'events',
  source_id: 'item',
  version: 'saved',
  state: 'review',
  output: { quality_score: 72, issues: [], suggestions: [] },
  checked_at: '2026-12-27T12:00:00Z',
  decided_at: null,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadQuality).mockResolvedValue(row);
});
function show(dirty = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QualityPanel
        contentType="events"
        recordId="item"
        onApplyField={vi.fn()}
        onJumpToField={vi.fn()}
        autoRun
        dirty={dirty}
      />
    </QueryClientProvider>,
  );
}
it('uses the saved review and approves only its version', async () => {
  show();
  fireEvent.click(await screen.findByText('Approve quality'));
  expect(decideQuality).toHaveBeenCalledWith(row, 'approved');
  expect(runQuality).not.toHaveBeenCalled();
});
it('holds decisions until changes are saved', async () => {
  show(true);
  expect((await screen.findByText('Approve quality')).closest('button')?.disabled).toBe(true);
});
it('offers no override for critical issues', async () => {
  vi.mocked(loadQuality).mockResolvedValue({ ...row, state: 'blocked' });
  show();
  await screen.findByText('Publication blocked');
  expect(screen.queryByText('Approve quality')).toBeNull();
});
it('runs pending checks once even when refetched', async () => {
  vi.mocked(loadQuality).mockResolvedValue({ ...row, output: null, state: 'pending' });
  show();
  await waitFor(() => expect(loadQuality).toHaveBeenCalledTimes(2));
  expect(runQuality).toHaveBeenCalledTimes(1);
});

it('counts only linked cases, even when the saved check needs review', async () => {
  vi.mocked(loadQuality).mockResolvedValue({
    ...row,
    cases: [{ id: 'case-id', label: 'Tags', title: 'men-only', reason: 'Source required' }],
  });
  show();
  await screen.findByText('Review queue · 1 open');
  expect(screen.getByText('Tags · men-only · Source required').getAttribute('href')).toBe(
    '/admin?selected=review-case:case-id',
  );
});

it('keeps the case visible after passing Quality without offering approval', async () => {
  vi.mocked(loadQuality).mockResolvedValue({
    ...row,
    state: 'passed',
    cases: [
      {
        id: 'photo',
        target: 'quality-other:item',
        label: 'Cover',
        title: null,
        reason: 'cover_photo',
      },
    ],
  });
  show();
  expect(await screen.findByText('Cover · cover photo')).toHaveAttribute(
    'href',
    '/admin?selected=quality-other:item',
  );
  expect(screen.getByText('Open in quality queue')).toBeTruthy();
  expect(screen.queryByText('Approve quality')).toBeNull();
});

it('keeps a paused check pending and offers no quality approval', async () => {
  vi.mocked(loadQuality).mockResolvedValue({ ...row, output: null, state: 'pending' });
  vi.mocked(runQuality).mockRejectedValueOnce(new Error(qualityPausedMessage));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent(qualityPausedMessage);
  expect(await screen.findByText('Check pending')).toBeTruthy();
  expect(screen.queryByText('Approve quality')).toBeNull();
  expect(decideQuality).not.toHaveBeenCalled();
});

it('hides the obsolete pause notice when the same saved version receives a result', async () => {
  vi.mocked(loadQuality).mockResolvedValueOnce({ ...row, output: null, state: 'pending' });
  vi.mocked(runQuality).mockRejectedValueOnce(new Error(qualityPausedMessage));
  show();
  await screen.findByText('Approve quality');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(runQuality).toHaveBeenCalledTimes(1);
});
