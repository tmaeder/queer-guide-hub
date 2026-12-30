/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const items = [
  {
    id: 'n-sos',
    kind: 'notification',
    subtype: 'sos',
    title: 'Safety notice',
    preview: 'Café Anonym has 2 open door-policy reports.',
    avatar_url: null,
    ts: new Date(Date.now() - 5 * 60_000).toISOString(),
    unread: true,
    open_target: '/help',
  },
  {
    id: 'notif_4cdbf777-8a37-4373-b70c-6ab36ec0b2b4',
    kind: 'notification',
    subtype: 'event_reminder',
    title: 'Doors in 2 hours',
    preview: 'Ballroom Is Burning · SchwuZ',
    avatar_url: null,
    ts: new Date(Date.now() - 60 * 60_000).toISOString(),
    unread: true,
    open_target: '/events/ballroom',
  },
  {
    id: 'n-group',
    kind: 'notification',
    subtype: 'new_post',
    title: 'Ballroom 101 invited you',
    preview: 'Weekly practice, Thursdays 19:00',
    avatar_url: null,
    ts: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    unread: false,
    open_target: '/groups/ballroom-101',
  },
];

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

vi.mock('@/hooks/useInboxFeed', () => ({
  useInboxFeed: () => ({ items, loading: false, unreadCount: 2 }),
  useInboxUnreadCounts: () => ({ alerts: 2 }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => mocks.navigate }));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: mocks.rpc,
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { SignalPanel } from '../SignalPanel';
import { untypedRpc } from '@/integrations/supabase/untyped';

const renderPanel = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SignalPanel />
    </QueryClientProvider>,
  );
};

describe('SignalPanel', () => {
  it('names itself Signal', () => {
    renderPanel();
    expect(screen.getByRole('heading', { name: 'Signal' })).toBeInTheDocument();
  });

  it('pins the safety notice OUTSIDE the read/unread list', () => {
    // Rule 1: "The safety notice never mixes." It is a sibling above the list,
    // not a row inside it — so it must not be inside the New / Earlier
    // sections that hold the ordinary rows.
    const { container } = renderPanel();
    const safety = screen.getByText('Safety notice').closest('button');
    expect(safety).toBeTruthy();

    const rows = container.querySelectorAll(
      'section[aria-label="New"] button, section[aria-label="Earlier"] button',
    );
    const rowText = Array.from(rows)
      .map((r) => r.textContent ?? '')
      .join(' ');
    expect(rowText).toContain('Doors in 2 hours');
    expect(rowText).not.toContain('Safety notice');
  });

  it('gives the safety notice no unread dot — it is a condition, not an item', () => {
    renderPanel();
    const safety = screen.getByText('Safety notice').closest('button')!;
    expect(within(safety).queryByText('Unread')).not.toBeInTheDocument();
  });

  it('marks unread rows with a labelled station dot, and read rows without one', () => {
    renderPanel();
    const unreadRow = screen.getByText('Doors in 2 hours').closest('button')!;
    const readRow = screen.getByText('Ballroom 101 invited you').closest('button')!;
    // Rule 2: presence/absence carries the state, so the cue survives
    // colour-blindness; the sr-only label carries it for screen readers.
    expect(within(unreadRow).getByText('Unread')).toBeInTheDocument();
    expect(within(readRow).queryByText('Unread')).not.toBeInTheDocument();
  });

  it('marks alerts read when the panel is opened, so the badge clears', async () => {
    vi.mocked(untypedRpc).mockClear();
    renderPanel();
    await waitFor(() => expect(untypedRpc).toHaveBeenCalledWith('mark_all_alerts_read'));
    expect(untypedRpc).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows that were new on this open marked as new', () => {
    renderPanel();
    const row = screen.getByText('Doors in 2 hours').closest('button')!;
    expect(within(row).getByText('Unread')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /mark all read/i })).not.toBeInTheDocument();
  });

  it('links out to notification settings', () => {
    renderPanel();
    const link = screen.getByRole('link', { name: 'Notification settings' });
    expect(link).toHaveAttribute('href', '/settings/notifications');
  });

  it('claims no quiet hours, because the product has none to report', () => {
    // The spec's strip says when the app will not ping you. There is no
    // quiet-hours model here yet, and a fixed "23:00–09:00" would be a promise
    // the notifier does not keep.
    renderPanel();
    expect(screen.queryByText(/quiet hours/i)).not.toBeInTheDocument();
  });

  it('navigates immediately and persists the selected unread alert in the background', async () => {
    renderPanel();
    fireEvent.click(screen.getByText('Doors in 2 hours').closest('button')!);

    expect(mocks.navigate).toHaveBeenCalledWith('/events/ballroom');
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('mark_inbox_alert_read', {
        p_item: 'notif_4cdbf777-8a37-4373-b70c-6ab36ec0b2b4',
      }),
    );
  });
});
