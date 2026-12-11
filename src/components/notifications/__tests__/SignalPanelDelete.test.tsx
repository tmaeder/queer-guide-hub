/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const ts = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const base = { kind: 'notification', avatar_url: null, preview: '', open_target: '/x' };
const items = [
  {
    ...base,
    id: 'notif_00000000-0000-0000-0000-000000000001',
    subtype: 'sos',
    title: 'SOS read',
    ts: ts(1),
    unread: false,
  },
  {
    ...base,
    id: 'notif_00000000-0000-0000-0000-000000000002',
    subtype: 'event_reminder',
    title: 'Unread event',
    ts: ts(2),
    unread: true,
  },
  {
    ...base,
    id: 'group_00000000-0000-0000-0000-000000000003',
    subtype: 'new_post',
    title: 'Read group post',
    ts: ts(3),
    unread: false,
  },
  {
    ...base,
    id: 'like_00000000-0000-0000-0000-000000000004',
    subtype: 'post_like',
    title: 'Read like',
    ts: ts(4),
    unread: false,
  },
];

const rpc = vi.fn().mockResolvedValue({ data: 3, error: null });
vi.mock('@/hooks/useInboxFeed', () => ({
  useInboxFeed: () => ({ items, loading: false, unreadCount: 1 }),
  useInboxUnreadCounts: () => ({ alerts: 1 }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: (...a: unknown[]) => rpc(...a) }));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

import { SignalPanel } from '../SignalPanel';

// The test i18n instance is not initialised, so the "Delete {{title}}" label is
// not interpolated here; find the delete control beside a row instead.
const deleteFor = (title: string) => {
  const row = screen.getByText(title).closest('button')!;
  return within(row.parentElement!).queryByRole('button', { name: /^Delete/ });
};

const renderPanel = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SignalPanel />
    </QueryClientProvider>,
  );

describe('SignalPanel — deleting read alerts', () => {
  beforeEach(() => rpc.mockClear());

  it('offers delete on read alerts only, never on unread', () => {
    renderPanel();
    expect(deleteFor('Read group post')).toBeInTheDocument();
    expect(deleteFor('Read like')).toBeInTheDocument();
    expect(deleteFor('Unread event')).toBeNull();
    expect(deleteFor('SOS read')).toBeNull();
  });

  it('keeps the delete button outside the row button (no nested interactive)', () => {
    renderPanel();
    const del = deleteFor('Read group post')!;
    expect(del.closest('button')).toBe(del);
    expect(del.parentElement?.closest('button')).toBeNull();
  });

  it('deletes one alert by its prefixed id', async () => {
    renderPanel();
    fireEvent.click(deleteFor('Read like')!);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('delete_inbox_alert', {
        p_item: 'like_00000000-0000-0000-0000-000000000004',
      }),
    );
  });

  it('opening an unread alert marks it read', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('Unread event'));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('mark_inbox_alert_read', {
        p_item: 'notif_00000000-0000-0000-0000-000000000002',
      }),
    );
  });

  it('asks before deleting all read alerts', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Delete read' }));
    expect(rpc).not.toHaveBeenCalledWith('delete_read_alerts');
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('delete_read_alerts'));
  });
});
