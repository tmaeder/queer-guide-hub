// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffReplyDialog } from '@/components/admin/StaffReplyDialog';
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  history: [] as { id: string; body: string; delivery_status: string }[],
  invoke: vi.fn(),
  close: vi.fn(),
  saved: vi.fn(),
  draft: null as null | { body: string; request_id: string; locked: boolean },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: mocks.rpc }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));
function mount() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <StaffReplyDialog
        ticketId="ticket-1"
        target={{
          source_type: 'contact',
          source_id: 'source-1',
          subject: 'Venue page',
          reply_address: 'test@example.invalid',
        }}
        onClose={mocks.close}
        onSaved={mocks.saved}
      />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.draft = null;
  mocks.history = [];
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === 'contact_center_replies') return { data: mocks.history, error: null };
    if (name === 'contact_center_draft_get') return { data: mocks.draft, error: null };
    if (name === 'contact_center_draft_save')
      mocks.draft = {
        body: String(args.p_body),
        request_id: String(args.p_request),
        locked: !!args.p_lock,
      };
    if (name === 'contact_center_draft_clear') mocks.draft = null;
    return { data: null, error: null };
  });
  mocks.invoke.mockImplementation(async (name: string) =>
    name === 'contact-center-assist'
      ? {
          data: {
            text: 'Suggested reply based on linked listing.',
            summary: 'Listing request',
            next_steps: ['Check hours'],
          },
          error: null,
        }
      : { data: { saved: true, sent: true }, error: null },
  );
});
describe('Reply assistance and recovery', () => {
  it('loads saved draft before allowing edits, then saves on close', async () => {
    mocks.draft = { body: 'Existing saved wording', request_id: 'saved-request', locked: false };
    mount();
    const input = await screen.findByLabelText('Reply message');
    expect(input).toHaveValue('Existing saved wording');
    fireEvent.change(input, { target: { value: 'Updated wording' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & close' }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalled());
    expect(mocks.draft?.body).toBe('Updated wording');
  });
  it('sends edited saved wording directly and clears the matching draft', async () => {
    mocks.draft = { body: 'Original', request_id: 'draft-1', locked: false };
    mount();
    fireEvent.change(await screen.findByLabelText('Reply message'), {
      target: { value: 'Edited' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalled());
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({
      request_id: 'draft-1',
      body: 'Edited',
    });
    expect(mocks.draft).toBeNull();
  });
  it('requires explicit follow-up after a conflicting delivery and never resends pending mail', async () => {
    mocks.draft = { body: 'Original', request_id: 'draft-1', locked: false };
    mocks.history = [{ id: 'draft-1', body: 'Other version', delivery_status: 'queued' }];
    const conflict = {
      data: null,
      error: { context: { status: 409, json: async () => ({ error: 'Conflict' }) } },
    };
    mocks.invoke.mockResolvedValueOnce(conflict).mockResolvedValueOnce(conflict);
    mount();
    fireEvent.change(await screen.findByLabelText('Reply message'), {
      target: { value: 'Edited' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText(/different version is pending/);
    expect(screen.queryByText('Send separate reply')).toBeNull();
    mocks.history[0].delivery_status = 'delivered';
    fireEvent.click(screen.getByRole('button', { name: 'Retry reply' }));
    const followUp = await screen.findByRole('button', { name: 'Send separate reply' });
    expect(mocks.invoke.mock.calls.map((call) => call[1].body.request_id)).toEqual([
      'draft-1',
      'draft-1',
    ]);
    expect(screen.getByText('Other version')).toBeInTheDocument();
    fireEvent.click(followUp);
    await waitFor(() => expect(mocks.close).toHaveBeenCalled());
    const sent = mocks.invoke.mock.calls[2][1].body;
    expect(sent.request_id).not.toBe('draft-1');
    expect(sent.body).toBe('Edited');
    expect(mocks.rpc).toHaveBeenCalledWith('contact_center_draft_clear', {
      p_ticket: 'ticket-1',
      p_request: sent.request_id,
    });
  });
  it('keeps an intentionally cleared saved draft empty after closing', async () => {
    mocks.draft = { body: 'Old wording', request_id: 'saved-request', locked: false };
    mount();
    fireEvent.change(await screen.findByLabelText('Reply message'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & close' }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalled());
    expect(mocks.draft?.body).toBe('');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('AI preview never overwrites the current draft or sends a message', async () => {
    mount();
    const input = await screen.findByLabelText('Reply message');
    fireEvent.change(input, { target: { value: 'My original wording' } });
    fireEvent.click(screen.getByRole('button', { name: 'Improve wording' }));
    await screen.findByRole('button', { name: 'Use suggestion' });
    expect(input).toHaveValue('My original wording');
    expect(mocks.invoke).toHaveBeenCalledWith('contact-center-assist', {
      body: {
        ticket_id: 'ticket-1',
        mode: 'polish',
        text: 'My original wording',
        language: 'same',
      },
    });
    expect(mocks.invoke.mock.calls.some((call) => call[0] === 'reply-to-staff-message')).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggestion' }));
    expect(input).toHaveValue('Suggested reply based on linked listing.');
    expect(input).toBeEnabled();
  });
  it('editing during AI generation prevents stale text replacing newer work', async () => {
    let resolve!: (value: unknown) => void;
    mocks.invoke.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    mount();
    const input = await screen.findByLabelText('Reply message');
    fireEvent.change(input, { target: { value: 'Initial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest reply' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: 'Newer wording' } });
    resolve({ data: { text: 'Old suggestion', summary: '', next_steps: [] }, error: null });
    expect(await screen.findByRole('button', { name: 'Use suggestion' })).toBeDisabled();
    expect(input).toHaveValue('Newer wording');
  });
  it('preserves same request identity across uncertain delivery and reopening', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: 'Outcome uncertain' }) } },
    });
    const first = mount();
    const input = await screen.findByLabelText('Reply message');
    fireEvent.change(input, { target: { value: 'Reviewed response' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('Outcome uncertain');
    expect(input).toBeDisabled();
    const firstId = mocks.invoke.mock.calls[0][1].body.request_id;
    expect(mocks.draft?.request_id).toBe(firstId);
    expect(mocks.draft?.locked).toBe(true);
    first.unmount();
    mount();
    expect(await screen.findByLabelText('Reply message')).toHaveValue('Reviewed response');
    fireEvent.click(screen.getByRole('button', { name: 'Retry reply' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.request_id).toBe(firstId);
    await waitFor(() => expect(mocks.close).toHaveBeenCalled());
  });
  it('AI errors retain editable text and show recovery message', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: 'AI allocation unavailable' }) } },
    });
    mount();
    const input = await screen.findByLabelText('Reply message');
    fireEvent.change(input, { target: { value: 'Keep my text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Shorten' }));
    await screen.findByText('AI allocation unavailable');
    expect(input).toHaveValue('Keep my text');
    expect(input).toBeEnabled();
  });
  it('failed draft load blocks sending and offers retry', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    mount();
    await screen.findByRole('button', { name: 'Retry loading draft' });
    expect(screen.queryByRole('button', { name: 'Send reply' })).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
