/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/hooks/useCMSContentMetadata', () => ({
  upsertCMSContentMetadata: vi.fn().mockResolvedValue({}),
  insertContentActions: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/components/admin/events/MergeEventsDialog', () => ({
  MergeEventsDialog: ({ eventIds }: { eventIds: string[] }) => <p>merge {eventIds.join(',')}</p>,
}));

import { BulkActionsBar } from '../BulkActionsBar';

const select = (contentType: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    contentType,
    tableName: contentType,
    id: `id-${i}`,
  }));
const mount = (contentType: string, count: number) =>
  render(<BulkActionsBar selections={select(contentType, count)} onClear={vi.fn()} />);
const mergeButton = () => screen.queryByRole('button', { name: 'Merge selected events' });

describe('BulkActionsBar', () => {
  it('renders empty selections', () => {
    const { container } = render(
      <BulkActionsBar selections={[]} onClear={vi.fn()} onComplete={vi.fn()} />,
    );
    expect(container).toBeTruthy();
  });

  it('merges two or more events, and only events', async () => {
    const { unmount } = mount('events', 2);
    fireEvent.click(mergeButton()!);
    expect(await screen.findByText('merge id-0,id-1')).toBeInTheDocument();
    unmount();
    mount('events', 1);
    expect(mergeButton()).toBeNull();
    mount('venues', 2);
    expect(mergeButton()).toBeNull();
  });

  it('limits a merge to six events', () => {
    mount('events', 7);
    expect(mergeButton()).toBeDisabled();
  });
});
