import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
const state = vi.hoisted(() => ({
  record: {} as Record<string, unknown> | undefined,
  loading: false,
  error: false,
  save: vi.fn(),
  saveHook: vi.fn(),
  editing: vi.fn(),
}));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));
vi.mock('@/hooks/useReviewContext', () => ({
  reviewInlineFields: () => ['description', 'website', 'ticket_url', 'event_type', 'tags'],
  useReviewContext: () => ({
    data: { record: state.record },
    isLoading: state.loading,
    isError: state.error,
  }),
  useSaveReviewFields: (...args: unknown[]) => {
    state.saveHook(...args);
    return { mutateAsync: state.save, isPending: false };
  },
}));
import { RepairSteps } from '../RepairSteps';
import { repairGuidance } from '../repairGuidance';
const item = {
  id: 'finding',
  queue_type: 'event-quality',
  entity_id: 'event',
  entity_table: 'events',
  meta: { issue_code: 'DESCRIPTION_MISSING' },
} as unknown as ReviewItem;
const description =
  'An evening of drag performances and live music at the local theatre, with a lineup published by the organiser.';
const content = () => (
  <MemoryRouter>
    <RepairSteps item={item} guidance={repairGuidance(item)!} onEditingChange={state.editing} />
  </MemoryRouter>
);
beforeEach(() => {
  vi.clearAllMocks();
  state.save.mockResolvedValue(undefined);
  state.loading = false;
  state.error = false;
  state.record = {
    id: 'event',
    description: '',
    updated_at: '2026-12-14T12:00:00Z',
    website: 'https://organiser.test/event',
  };
});
it('shows concrete checks, source link and a multiline editor for a missing description', () => {
  render(content());
  expect(screen.getByRole('heading', { name: 'Fix description' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Description' }).tagName).toBe('TEXTAREA');
  expect(screen.getByRole('link', { name: 'Open organiser.test' })).toHaveAttribute(
    'href',
    'https://organiser.test/event',
  );
  expect(
    screen.queryByText('Open the event and correct the reported problem (see evidence below).'),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit event fields' })).not.toBeInTheDocument();
  expect(screen.queryByText('Location')).not.toBeInTheDocument();
});
it('waits for the current record before claiming its source is missing', () => {
  state.record = undefined;
  state.loading = true;
  const { rerender } = render(content());
  expect(screen.getByRole('status')).toHaveTextContent('Loading current event fields');
  expect(screen.queryByText(/No organiser or ticket link/)).not.toBeInTheDocument();
  state.loading = false;
  state.record = { description: '', updated_at: '2026-12-14T12:00:00Z' };
  rerender(content());
  expect(screen.getByText(/No organiser or ticket link/)).toBeVisible();
});
it('does not turn a failed source lookup into a missing-source claim', () => {
  state.record = undefined;
  state.error = true;
  render(content());
  expect(screen.queryByText(/No organiser or ticket link/)).not.toBeInTheDocument();
});
it('keeps a short draft and explains what is needed instead of claiming it was repaired', async () => {
  render(content());
  fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
    target: { value: 'Too short' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('at least 80 characters'),
  );
  expect(state.save).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Too short');
  expect(state.editing).toHaveBeenLastCalledWith(true);
});
it('saves only the edited field and releases the navigation lock after success', async () => {
  render(content());
  fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
    target: { value: description },
  });
  expect(state.editing).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(state.save).toHaveBeenCalledWith({ description }));
  await waitFor(() => expect(state.editing).toHaveBeenLastCalledWith(false));
  expect(state.saveHook).toHaveBeenLastCalledWith(
    'events',
    'event',
    '2026-12-14T12:00:00Z',
    expect.objectContaining({ description: '', updated_at: '2026-12-14T12:00:00Z' }),
    item,
  );
});
it('preserves the draft and original version across refreshes and failed saves', async () => {
  const { rerender } = render(content());
  fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
    target: { value: description },
  });
  state.record = {
    ...state.record,
    description: 'Another editor changed this.',
    updated_at: '2026-12-14T13:00:00Z',
  };
  rerender(content());
  state.save.mockRejectedValueOnce(new Error('Record changed; reload before saving.'));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Record changed'));
  expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue(description);
  expect(state.saveHook).toHaveBeenLastCalledWith(
    'events',
    'event',
    '2026-12-14T12:00:00Z',
    expect.objectContaining({ description: '', updated_at: '2026-12-14T12:00:00Z' }),
    item,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(state.editing).toHaveBeenLastCalledWith(false));
  expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue(
    'Another editor changed this.',
  );
});
