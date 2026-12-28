import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { QualityPanel } from '../QualityPanel';
import { decideQuality, loadQuality, runQuality, type SavedQuality } from '@/lib/cms/quality';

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
