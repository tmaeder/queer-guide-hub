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
