// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import ContactContextPanel from '../ContactContextPanel';
import type { ContactTicket } from '@/lib/contactCenter';
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  link: vi.fn(),
  users: vi.fn(),
  insert: vi.fn(),
}));
vi.mock('@/hooks/useContactCenter', () => ({ useContactContext: mocks.context }));
vi.mock('@/lib/adminUsers', () => ({ fetchAdminUsers: mocks.users }));
vi.mock('@/components/admin/users/UserDetailSheet', () => ({
  UserDetailSheet: ({ user, open }: { user: { user_id: string }; open: boolean }) =>
    open ? <div role="dialog">Account {user.user_id}</div> : null,
}));
const ticket = { id: 'ticket-1', sender: 'Mina', source_type: 'contact' } as ContactTicket;
function mount(target = ticket) {
  return render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ContactContextPanel ticket={target} onInsert={mocks.insert} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.users.mockResolvedValue({
    data: [{ id: 'profile-1', user_id: 'member-1' }],
    totalCount: 1,
  });
  mocks.context.mockReturnValue({
    context: {
      data: {
        account: {
          user_id: 'member-1',
          display_name: 'Mina',
          username: 'mina',
          provenance: 'email_match_unverified',
        },
        related_tickets: [
          { id: 'old-ticket', number: 18, status: 'resolved', subject: 'Previous request' },
        ],
      },
    },
    content: {
      isSuccess: true,
      data: [
        {
          doc_id: 'venue-1',
          entity_type: 'venue',
          entity_id: 'venue-id',
          title: 'Blue House',
          slug: 'blue-house',
          linked: false,
        },
      ],
    },
    link: { mutate: mocks.link },
    invite: { mutate: vi.fn(), reset: vi.fn() },
    invitations: { data: [], refetch: vi.fn() },
  });
});
describe('Customer and content integration', () => {
  it('uses the sender display name before an angle-bracket address for content search', () => {
    mount({ ...ticket, sender: '  Mina <mina@example.invalid> ' });
    expect(screen.getByRole('textbox', { name: 'Search related content' })).toHaveValue('Mina');
    expect(mocks.context).toHaveBeenLastCalledWith(ticket.id, 'Mina');
  });

  it('labels email-only matches as unverified and links previous requests', () => {
    mount();
    expect(screen.getByText(/sender identity unverified/)).toBeVisible();
    expect(screen.getByRole('link', { name: '#18 · Previous request' })).toHaveAttribute(
      'href',
      '/admin/postfach?view=all&ticket=old-ticket',
    );
  });
  it('links only an existing content reference and inserts canonical public URL', () => {
    mount();
    expect(screen.getByRole('link', { name: 'View public page' })).toHaveAttribute(
      'href',
      '/venues/blue-house',
    );
    expect(screen.getByRole('link', { name: 'Edit content' })).toHaveAttribute(
      'href',
      '/admin/content/venues?edit=venue-id',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Link to ticket' }));
    expect(mocks.link).toHaveBeenCalledWith({ doc: 'venue-1', remove: false });
    fireEvent.click(screen.getByRole('button', { name: 'Insert link in reply' }));
    expect(mocks.insert).toHaveBeenCalledWith('Blue House: https://queer.guide/venues/blue-house');
  });
  it.each([
    ['news', 'news_articles'],
    ['marketplace', 'marketplace_listings'],
  ])('opens %s through registered CMS route', (entityType, registryKey) => {
    const context = mocks.context();
    context.content.data[0].entity_type = entityType;
    mount();
    expect(screen.getByRole('link', { name: 'Edit content' })).toHaveAttribute(
      'href',
      `/admin/content/${registryKey}?edit=venue-id`,
    );
  });
  it('opens the exact account through existing guarded admin-user API', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Open user account' }));
    await waitFor(() =>
      expect(mocks.users).toHaveBeenCalledWith({ p_ids: ['member-1'], p_per_page: 1 }),
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent('Account member-1');
  });
});

describe('Management invitations', () => {
  const item = { doc_id: 'venue:1', title: '101 Club', email: 'club@example.org', can_send: true };
  it('requires confirmation for the matching destination and supports cancellation', () => {
    const ctx = mocks.context();
    ctx.invitations.data = [item];
    mount();
    fireEvent.click(screen.getByText('Invite to manage'));
    expect(screen.getByText(item.email)).toBeVisible();
    fireEvent.click(screen.getByText('Cancel'));
    expect(ctx.invite.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Invite to manage'));
    fireEvent.click(screen.getByText('Confirm send'));
    expect(ctx.invite.mutate).toHaveBeenCalledWith(item, expect.any(Object));
  });
  it('confirms the private sender address without changing public details', () => {
    const ctx = mocks.context();
    const privateItem = { ...item, can_send: false, can_invite_sender: true };
    ctx.invitations.data = [privateItem];
    mount();
    fireEvent.click(screen.getByText('Invite sender privately'));
    expect(screen.getByText(item.email)).toBeVisible();
    expect(screen.getByText(/public contact details stay unchanged/)).toBeVisible();
    expect(ctx.invite.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirm send'));
    expect(ctx.invite.mutate).toHaveBeenCalledWith(privateItem, expect.any(Object));
  });
  it('separates delivery from acceptance and inserts guidance without a token', () => {
    const ctx = mocks.context();
    ctx.invitations.data = [
      { ...item, can_send: false, status: 'sent', delivery: 'delivered', expires_at: '2027-01-22' },
    ];
    mount();
    expect(screen.getByText(/Email · delivered/)).toBeVisible();
    expect(screen.getByText(/Awaiting acceptance/)).toBeVisible();
    expect(screen.getByText(/Expires/)).toBeVisible();
    fireEvent.click(screen.getByText('Refresh'));
    expect(ctx.invitations.refetch).toHaveBeenCalled();
    fireEvent.click(screen.getByText('Insert instructions in reply'));
    expect(mocks.insert).toHaveBeenCalledWith(expect.stringContaining('/hub/listings'));
    expect(screen.queryByText('Invite to manage')).toBeNull();
  });
  it.each([
    ['sent', 'outreach', '30 days'],
    ['expired', 'self_service', '24 hours'],
  ])('confirms replacement of %s invitations', (status, origin, duration) => {
    const ctx = mocks.context();
    const previous = {
      ...item,
      can_send: false,
      can_resend: true,
      invitation_id: 'prior',
      status,
      origin,
    };
    ctx.invitations.data = [previous];
    mount();
    fireEvent.click(screen.getByText('Resend invitation'));
    expect(screen.getByText(/previous link will stop working/)).toHaveTextContent(duration);
    fireEvent.click(screen.getByText('Cancel'));
    expect(ctx.invite.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Resend invitation'));
    fireEvent.click(screen.getByText('Confirm resend'));
    expect(ctx.invite.mutate).toHaveBeenCalledWith(previous, expect.any(Object));
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it.each(['claimed', 'declined', 'bounced', 'sent'])(
    'hides resend for ineligible %s invitations',
    (status) => {
      mocks.context().invitations.data = [
        { ...item, status, invitation_id: 'prior', can_resend: status !== 'sent' },
      ];
      mount();
      expect(screen.queryByText('Resend invitation')).toBeNull();
    },
  );
  it('shows pending review after acceptance', () => {
    mocks.context().invitations.data = [{ ...item, status: 'claimed', claim: 'pending' }];
    mount();
    expect(screen.getByText('Invitation · Accepted')).toBeVisible();
    expect(screen.getByText('Management access · pending')).toBeVisible();
    expect(screen.queryByText('Insert instructions in reply')).toBeNull();
  });
  it('hides actions for ineligible listings and spam', () => {
    mocks.context().invitations.data = [{ ...item, can_send: false }];
    const { unmount } = mount();
    expect(screen.queryByText('Invite to manage')).toBeNull();
    unmount();
    mocks.context().invitations.data = [item];
    mount({ ...ticket, status: 'spam' });
    expect(screen.queryByText('Listing management')).toBeNull();
  });
});

describe('Direct listing management', () => {
  it('shows existing ownership and offers guidance only to the owner', () => {
    mocks.context().invitations.data = [
      {
        doc_id: 'venue:1',
        title: 'POP',
        linked: true,
        managed: true,
        email: 'Marcus@example.org',
        owner_email: 'marcus@example.org',
        status: 'sent',
        delivery: 'delivered',
      },
      {
        doc_id: 'venue:2',
        title: 'Other',
        linked: true,
        managed: true,
        email: 'Marcus@example.org',
        owner_email: 'another@example.org',
      },
    ];
    mount();
    expect(screen.getByText('Verified owner · marcus@example.org')).toBeVisible();
    expect(screen.queryByText('Assign to account')).toBeNull();
    expect(screen.queryByText('Insert instructions in reply')).toBeNull();
    fireEvent.click(screen.getByText('Insert management instructions'));
    expect(mocks.insert).toHaveBeenCalledWith(expect.stringContaining('manage POP'));
  });
});
