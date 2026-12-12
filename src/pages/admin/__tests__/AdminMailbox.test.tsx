// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffMailbox as AdminMailbox } from '../AdminMailbox';

const mocks = vi.hoisted(() => ({
  isAdmin: true,
  emails: vi.fn(),
  forms: vi.fn(),
  reports: vi.fn(),
  from: vi.fn(),
  eq: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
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
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: mocks.from,
  untypedRpc: mocks.rpc,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));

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
  localStorage.clear();
  mocks.isAdmin = true;
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.invoke.mockResolvedValue({ data: { saved: true, sent: true }, error: null });
  mocks.forms.mockResolvedValue({ data: [], error: null });
  mocks.reports.mockResolvedValue({ data: [], error: null });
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
      table === 'staff_message_archives'
        ? Promise.resolve({ data: [], error: null })
        : table === 'email_ingestions'
          ? {
              eq: (...args: unknown[]) => {
                mocks.eq(...args);
                return { order: () => ({ limit: mocks.emails }) };
              },
            }
          : table === 'contact_submissions'
            ? { order: () => ({ limit: mocks.forms }) }
            : table === 'community_submissions'
              ? { in: () => ({ order: () => ({ limit: mocks.reports }) }) }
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
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    expect(
      screen.queryByRole('region', { name: 'Public email and contact forms' }),
    ).not.toBeInTheDocument();
  });

  it('keeps public mail admin-only', async () => {
    mocks.isAdmin = false;
    mount();
    expect(await screen.findByText('Internal message')).toBeVisible();
    expect(mocks.emails).not.toHaveBeenCalled();
    expect(mocks.forms).not.toHaveBeenCalled();
    expect(mocks.reports).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('region', { name: 'Public email and contact forms' }),
    ).not.toBeInTheDocument();
  });

  it('shows retryable errors while keeping internal messages visible', async () => {
    mocks.emails.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load all incoming messages.',
    );
    expect(screen.getByText('Internal message')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry inbox' }));
    expect(await screen.findByText('Public DMCA message')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

describe('Staff messages contact forms', () => {
  it.each(['support', 'partnerships', 'safety', 'legal', 'accessibility', 'other'])(
    'shows historical %s contact submissions without depending on email delivery',
    async (category) => {
      mocks.forms.mockResolvedValue({
        data: [
          {
            id: 'form-1',
            name: 'Visitor',
            email: 'visitor@example.com',
            category,
            message: 'Historical contact message',
            created_at: '2026-01-01T10:00:00Z',
          },
        ],
        error: null,
      });
      mount();
      const summary = await screen.findByText(`Contact: ${category}`);
      expect(
        screen.getByText(`From: Visitor <visitor@example.com> · Via: Contact form · ${category}`),
      ).toBeVisible();
      fireEvent.click(summary);
      expect(screen.getByText('Historical contact message')).toBeVisible();
      expect(screen.getByText('Public DMCA message')).toBeVisible();
    },
  );

  it.each(['safety', 'bug', 'correction'])(
    'shows %s report forms with contact email and body',
    async (category) => {
      mocks.reports.mockResolvedValue({
        data: [
          {
            id: 'report-1',
            content_type: category === 'correction' ? 'correction' : 'feedback',
            data: {
              title: 'Report from contact page',
              category,
              description: 'Private report details',
              contact_email: 'reporter@example.com',
            },
            submitted_at: '2026-12-11T18:00:00Z',
          },
        ],
        error: null,
      });
      mount();
      const summary = await screen.findByText('Report from contact page');
      fireEvent.click(summary);
      expect(screen.getByText('Private report details')).toBeVisible();
      expect(screen.getByText(/From: reporter@example.com/)).toBeVisible();
    },
  );

  it('keeps delivered email visible when contact storage fails', async () => {
    mocks.forms.mockResolvedValue({ data: null, error: new Error('offline') });
    mount();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByText('Public DMCA message')).toBeVisible();
    expect(screen.queryByText('No incoming messages yet.')).not.toBeInTheDocument();
  });
});

describe('direct staff inbox replies', () => {
  it('sends a public email reply using only its source identity and preserves failed draft for retry', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: 'Temporary failure' }) } },
    });
    mount();
    const subject = await screen.findByText('Public DMCA message');
    fireEvent.click(subject);
    fireEvent.click(within(subject.closest('li')!).getByRole('button', { name: 'Reply' }));
    const body = screen.getByRole('textbox', { name: 'Reply message' });
    fireEvent.change(body, { target: { value: 'Private direct response' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Temporary failure')).toBeVisible();
    expect(body).toHaveValue('Private direct response');
    expect(body).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry reply' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[0]).toEqual(mocks.invoke.mock.calls[1]);
    expect(mocks.invoke.mock.calls[0][1].body).toEqual({
      source_type: 'email',
      source_id: 'mail-1',
      body: 'Private direct response',
      request_id: expect.any(String),
    });
  });

  it('shows recipient-specific reply history in the thread and Sent', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: 'reply-1',
          source_type: 'email',
          source_id: 'mail-1',
          sender_id: 'staff-1',
          recipient: 'sender@example.com',
          body: 'Saved outgoing reply',
          created_at: '2026-12-11T18:00:00Z',
          delivery_status: 'delivered',
        },
      ],
      error: null,
    });
    mount();
    fireEvent.click(await screen.findByText('Public DMCA message'));
    expect(await screen.findByText('Saved outgoing reply')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    expect(screen.getByText('Saved outgoing reply')).toBeVisible();
  });

  it('explains anonymous reports without a reply address', async () => {
    mocks.reports.mockResolvedValue({
      data: [
        {
          id: 'anonymous',
          content_type: 'feedback',
          data: { title: 'Anonymous report', description: 'No email supplied' },
          submitted_at: '2026-12-11T18:00:00Z',
        },
      ],
      error: null,
    });
    mount();
    const subject = await screen.findByText('Anonymous report');
    fireEvent.click(subject);
    expect(screen.getByText('No reply address supplied.')).toBeVisible();
    expect(
      within(subject.closest('li')!).queryByRole('button', { name: 'Reply' }),
    ).not.toBeInTheDocument();
  });
});

describe('staff inbox triage controls', () => {
  it('moves completed reports to Archive and keeps search scoped to visible messages', async () => {
    mocks.reports.mockResolvedValue({
      data: [
        {
          id: 'done-1',
          content_type: 'feedback',
          feedback_status: 'done',
          data: { title: 'Resolved old bug', description: 'Fixed' },
          submitted_at: '2026-12-01',
        },
      ],
      error: null,
    });
    mount();
    await screen.findByText('Public DMCA message');
    expect(screen.queryByText('Resolved old bug')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search messages' }), {
      target: { value: 'missing' },
    });
    expect(screen.queryByText('Public DMCA message')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search messages' }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const title = await screen.findByText('Resolved old bug');
    expect(screen.queryByText('No messages.')).not.toBeInTheDocument();
    fireEvent.click(title);
    fireEvent.click(within(title.closest('li')!).getByRole('button', { name: 'Restore to inbox' }));
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('staff_message_archive', {
        p_source_type: 'report',
        p_source_id: 'done-1',
        p_restore: true,
      }),
    );
  });
  it('marks only successful deliveries answered, leaving failed replies unanswered', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: 'reply-1',
          source_type: 'email',
          source_id: 'mail-1',
          delivery_status: 'failed',
          created_at: '2026-12-11',
          recipient: 'sender@example.com',
          body: 'failed reply',
        },
      ],
      error: null,
    });
    mount();
    const title = await screen.findByText('Public DMCA message');
    expect(within(title.closest('li')!).getByText('Unanswered')).toBeVisible();
  });
});
