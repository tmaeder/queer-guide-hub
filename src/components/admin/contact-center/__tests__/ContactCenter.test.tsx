// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ContactCenter from '../ContactCenter';
import type { ContactTicket } from '@/lib/contactCenter';
const mocks = vi.hoisted(() => ({
  center: vi.fn(),
  conversation: vi.fn(),
  update: vi.fn(),
  note: vi.fn(),
  refresh: vi.fn(),
  reply: vi.fn(),
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('../ContactContextPanel', () => ({ default: () => null }));
vi.mock('@/hooks/useContactCenter', () => ({
  useContactCenter: mocks.center,
  useContactCenterStaff: () => ({ data: [] }),
  useContactConversation: mocks.conversation,
}));
vi.mock('@/components/admin/StaffReplyDialog', () => ({
  StaffReplyHistory: () => null,
  StaffReplyDialog: ({ target }: { target: { reply_address: string } }) => (
    <div role="dialog">Reply to {target.reply_address}</div>
  ),
}));
const ticket: ContactTicket = {
  id: 'ticket-1',
  number: 14,
  source_type: 'contact',
  source_id: 'contact-1',
  subject: 'Venue correction',
  sender: 'Mina',
  reply_address: 'mina@example.com',
  to_address: '',
  body: '<script>literal content</script>',
  can_reply: true,
  issue_url: 'javascript:alert(1)',
  status: 'open',
  priority: 'normal',
  queue: 'general',
  assignee_id: null,
  assignee_name: 'Unassigned',
  received_at: '2026-12-01T12:00:00Z',
  response_due_at: '2026-12-03T12:00:00Z',
  first_response_at: null,
  version: 2,
};
function mount(path = '/admin/postfach') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <ContactCenter />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation(async (method: string, args: Record<string, unknown>) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? {
            rows:
              args.p_query === 'Mina' || args.p_org
                ? [
                    {
                      name: 'Mina GmbH',
                      organization_id: 'org1',
                      relationship_id: null,
                      member_id: null,
                    },
                    {
                      name: 'Mina May',
                      member_id: 'member1',
                      organization_id: null,
                      relationship_id: null,
                    },
                  ]
                : [],
            total: 2,
            due: 0,
          }
        : method === 'inbox_contact_timeline'
          ? {
              rows: [
                {
                  id: 'routing',
                  kind: 'ticket_event',
                  body: 'Automatically routed to General support',
                  created_at: '2026-10-01',
                },
              ],
              total: 1,
            }
          : null,
  }));

  mocks.center.mockReturnValue({
    user: { id: 'admin-1' },
    list: {
      data: { tickets: [ticket], total: 1, counts: { active: 1, unassigned: 1, overdue: 1 } },
      isPending: false,
      isFetching: false,
    },
    rules: {
      data: [
        {
          queue: 'general',
          label: 'General support',
          priority: 'normal',
          response_hours: 48,
          enabled: true,
        },
      ],
    },
    staff: { data: [{ id: 'admin-1', name: 'Staff person' }] },
    update: { mutate: mocks.update, isPending: false },
    refresh: mocks.refresh,
  });
  mocks.conversation.mockReturnValue({
    events: {
      data: [
        {
          id: 'event-1',
          actor_id: null,
          kind: 'intake',
          body: 'Automatically routed to General support',
          created_at: '2026-12-01T12:00:00Z',
        },
      ],
    },
    replies: { data: [], isPending: false, isError: false },
    note: { mutate: mocks.note },
  });
});
afterEach(() => vi.useRealTimers());
describe('Contact center', () => {
  it('debounces search and includes resolved tickets by default', () => {
    vi.useFakeTimers();
    mount();
    fireEvent.change(screen.getByLabelText('Search tickets, members and businesses'), {
      target: { value: '  Mina Zürich  ' },
    });
    expect(mocks.center).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: '', view: 'active' }),
      null,
    );
    act(() => vi.advanceTimersByTime(300));
    expect(mocks.center).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Mina Zürich', view: 'all' }),
      null,
    );
    expect(screen.getByText(/Searching all tickets, including resolved/)).toBeVisible();
    fireEvent.keyDown(screen.getByLabelText('Search tickets, members and businesses'), {
      key: 'Escape',
    });
    expect(screen.getByLabelText('Search tickets, members and businesses')).toHaveValue('');
  });
  it('keeps explicit views while searching and resets pagination and selection', () => {
    vi.useFakeTimers();
    mount('/admin/postfach?view=resolved&page=3&ticket=ticket-1');
    fireEvent.change(screen.getByLabelText('Search tickets, members and businesses'), {
      target: { value: 'mina' },
    });
    act(() => vi.advanceTimersByTime(300));
    expect(mocks.center).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'mina', view: 'resolved', page: 0 }),
      null,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByLabelText('Search tickets, members and businesses')).toHaveValue('');
  });

  it('loads resolved deep links independently from the current queue', () => {
    const center = mocks.center();
    mocks.center.mockReturnValue({
      ...center,
      selectedTicket: {
        data: {
          ...ticket,
          id: 'resolved-ticket',
          number: 99,
          subject: 'Resolved request',
          status: 'resolved',
        },
      },
    });
    mount('/admin/postfach?ticket=resolved-ticket');
    expect(screen.getByRole('heading', { name: 'Resolved request' })).toBeVisible();
    expect(screen.getByRole('article', { name: 'Ticket #99' })).toBeVisible();
  });
  it('does not silently substitute another ticket for an unavailable deep link', () => {
    const center = mocks.center();
    mocks.center.mockReturnValue({ ...center, selectedTicket: { isError: true } });
    mount('/admin/postfach?ticket=deleted-ticket');
    expect(screen.getByRole('alert')).toHaveTextContent('Selected ticket could not be loaded');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('renders source content as text, keeps activity separate and blocks unsafe issue links', async () => {
    mount();
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeVisible();
    expect(screen.getAllByText('<script>literal content</script>').length).toBeGreaterThan(0);
    expect(document.querySelector('script')).toBeNull();
    expect(screen.queryByRole('link', { name: /Linked engineering/ })).toBeNull();
    expect(await screen.findByText('Automatically routed to General support')).toBeVisible();
  });
  it('passes current ticket version with assignment and status changes', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(mocks.update).toHaveBeenCalledWith({ ticket, patch: { assignee_id: 'admin-1' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'resolved' } });
    expect(mocks.update).toHaveBeenCalledWith({ ticket, patch: { status: 'resolved' } });
  });
  it('marks a ticket as spam through its status and opens the Spam view', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'spam' } });
    expect(mocks.update).toHaveBeenCalledWith({ ticket, patch: { status: 'spam' } });
    fireEvent.change(screen.getByLabelText('More ticket views'), { target: { value: 'spam' } });
    expect(mocks.center).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'spam' }), null);
  });
  it('offers status changes while keeping replies closed on spam tickets', () => {
    const center = mocks.center();
    const spamTicket = { ...ticket, status: 'spam' };
    mocks.center.mockReturnValue({
      ...center,
      list: { ...center.list, data: { ...center.list.data, tickets: [spamTicket] } },
    });
    mount('/admin/postfach?view=spam');
    expect(screen.queryByRole('button', { name: 'Reply to customer' })).toBeNull();
    expect(screen.getByLabelText('Status')).toHaveValue('spam');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'resolved' } });
    expect(mocks.update).toHaveBeenCalledWith({
      ticket: spamTicket,
      patch: { status: 'resolved' },
    });
  });
  it('URL-backed views and channel filters update query independently', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /^Assigned to me/ }));
    expect(mocks.center).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'mine' }), null);
    fireEvent.change(screen.getByLabelText('Channel'), { target: { value: 'report' } });
    expect(mocks.center).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: 'mine', source: 'report' }),
      null,
    );
  });
  it('retains a private note on failure and sends it only through note mutation', () => {
    mount();
    fireEvent.change(screen.getByLabelText(/Private note/), {
      target: { value: 'Verify official address' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(mocks.note).toHaveBeenCalledWith('Verify official address', expect.any(Object));
    expect(screen.getByLabelText(/Private note/)).toHaveValue('Verify official address');
  });
  it('blocks replying when history cannot load or no address exists', () => {
    mocks.conversation.mockReturnValue({
      events: { data: [] },
      replies: { isError: true },
      note: {},
    });
    mount();
    expect(screen.getByRole('button', { name: 'Reply to customer' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load reply history');
  });
  it('opens existing idempotent reply pipeline with source identity', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Reply to customer' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Reply to mina@example.com');
  });
  it('shows recoverable error instead of an empty queue when load fails', () => {
    const center = mocks.center();
    mocks.center.mockReturnValue({ ...center, list: { isError: true } });
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load tickets');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.refresh).toHaveBeenCalled();
  });
  it('automation settings expose actual routing rules and fallback restriction', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Automation' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Intake automation' })).toBeVisible();
    expect(within(dialog).getByRole('checkbox', { name: 'Enabled' })).toBeDisabled();
    expect(within(dialog).getByRole('spinbutton', { name: 'Response target (hours)' })).toHaveValue(
      48,
    );
  });
});

it('advances only after successful resolution and resets queue filters', () => {
  const center = mocks.center();
  center.list.data.tickets.push({ ...ticket, id: 'second', number: 15, subject: 'Second request' });
  center.list.data.total = 2;
  mount('/admin/postfach?ticket=ticket-1&source=contact&queue=general');
  fireEvent.click(screen.getByRole('button', { name: 'Resolve & next' }));
  expect(mocks.update).toHaveBeenCalledWith(
    { ticket, patch: { status: 'resolved' } },
    expect.any(Object),
  );
  expect(screen.getByRole('article', { name: 'Ticket #14' })).toBeVisible();
  act(() => mocks.update.mock.calls[0][1].onSuccess());
  expect(screen.getByRole('article', { name: 'Ticket #15' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Previous ticket' }));
  expect(screen.getByRole('article', { name: 'Ticket #14' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(mocks.center).toHaveBeenLastCalledWith(
    expect.objectContaining({ queue: 'all', source: 'all' }),
    null,
  );
});

it('keeps private drafts separate while moving between tickets', () => {
  const center = mocks.center();
  center.list.data.tickets.push({ ...ticket, id: 'second', number: 15 });
  mount();
  fireEvent.change(screen.getByLabelText(/Private note/), {
    target: { value: 'Still investigating' },
  });
  expect(screen.getByRole('button', { name: 'Resolve & next' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Next ticket' }));
  expect(screen.getByLabelText(/Private note/)).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Previous ticket' }));
  expect(screen.getByLabelText(/Private note/)).toHaveValue('Still investigating');
});

it('keeps ticket, member and business matches together with one timeline', async () => {
  mount();
  const search = screen.getByLabelText('Search tickets, members and businesses');
  fireEvent.change(search, { target: { value: 'Mina' } });
  const company = await screen.findByRole('button', { name: /Mina GmbH/ });
  expect(screen.getByRole('button', { name: /Mina May/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /#14/ })).toBeVisible();
  expect(mocks.center).toHaveBeenLastCalledWith(
    expect.objectContaining({ search: 'Mina', view: 'all' }),
    null,
  );
  fireEvent.click(company);
  expect(await screen.findByRole('heading', { name: 'Mina GmbH' })).toBeVisible();
  expect(screen.getAllByRole('region', { name: 'Contact timeline' })).toHaveLength(1);
  expect(rpc).toHaveBeenCalledWith(
    'inbox_contact_timeline',
    expect.objectContaining({ p_org: 'org1' }),
  );
  fireEvent.click(screen.getByRole('button', { name: /#14/ }));
  expect(await screen.findByRole('article', { name: 'Ticket #14' })).toBeVisible();
  expect(search).toHaveValue('Mina');
  expect(screen.getAllByRole('region', { name: 'Contact timeline' })).toHaveLength(1);
  expect(rpc).toHaveBeenCalledWith(
    'inbox_contact_timeline',
    expect.objectContaining({ p_ticket: ticket.id }),
  );
});
