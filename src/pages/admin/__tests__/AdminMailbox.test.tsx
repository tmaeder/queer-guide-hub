// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminMailbox from '../AdminMailbox';

const mocks = vi.hoisted(() => ({
  isAdmin: true,
  emails: vi.fn(),
  from: vi.fn(),
  eq: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'staff-1' } }) }));
vi.mock('@/hooks/useAdminRoles', () => ({ useAdminRoles: () => ({ isAdmin: mocks.isAdmin }) }));
vi.mock('@/components/admin/frames/AdminArchetypeHeader', () => ({
  AdminArchetypeHeader: ({
    title,
    actions,
  }: {
    title: React.ReactNode;
    actions: React.ReactNode;
  }) => (
    <header>
      {title}
      {actions}
    </header>
  ),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedFrom: mocks.from }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdminMailbox />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
  mocks.emails.mockResolvedValue({
    data: [
      {
        id: 'mail-1',
        from_address: 'sender@example.com',
        to_address: 'dmca@queer.guide',
        subject: 'Public DMCA message',
        body_text: 'Private body Zürich 🌈 <script>literal</script>',
        received_at: '2026-12-11T18:00:00Z',
      },
    ],
    error: null,
  });
  mocks.from.mockImplementation((table: string) => ({
    select: () =>
      table === 'email_ingestions'
        ? {
            eq: (...args: unknown[]) => {
              mocks.eq(...args);
              return { order: () => ({ limit: mocks.emails }) };
            },
          }
        : table === 'admin_messages'
          ? {
              order: async () => ({
                data: [
                  {
                    id: 'internal-1',
                    sender_id: 'staff-2',
                    recipient_id: 'staff-1',
                    subject: 'Internal message',
                    body: 'Staff conversation',
                    is_draft: false,
                    is_read: true,
                  },
                ],
                error: null,
              }),
            }
          : { in: async () => ({ data: [], error: null }) },
  }));
});

describe('Staff messages public inbox', () => {
  it('shows received public email beside internal mail and expands plain text safely', async () => {
    mount();
    const summary = await screen.findByText('Public DMCA message');
    expect(screen.getByText(/From: sender@example.com · To: dmca@queer.guide/)).toBeVisible();
    expect(await screen.findByText('Internal message')).toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByText('Private body Zürich 🌈 <script>literal</script>')).toBeVisible();
    expect(document.querySelector('script')).toBeNull();
    expect(mocks.eq).toHaveBeenCalledWith('ai_extraction->>source', 'public_admin_email');
    fireEvent.click(screen.getByRole('button', { name: 'Sent', exact: true }));
    expect(screen.queryByRole('region', { name: 'Public email' })).not.toBeInTheDocument();
  });

  it('keeps public mail admin-only', async () => {
    mocks.isAdmin = false;
    mount();
    expect(await screen.findByText('Internal message')).toBeVisible();
    expect(mocks.emails).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Public email' })).not.toBeInTheDocument();
  });

  it('shows retryable errors while keeping internal messages visible', async () => {
    mocks.emails.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load public emails.');
    expect(screen.getByText('Internal message')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry emails' }));
    expect(await screen.findByText('Public DMCA message')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
