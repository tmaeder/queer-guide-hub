// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { StaffReplyDialog } from '@/components/admin/StaffReplyDialog';
import { replyMacros } from '@/lib/contactCenter';
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
function mount() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <StaffReplyDialog
        target={{
          source_type: 'contact',
          source_id: 'source-1',
          subject: 'Request',
          reply_address: 'test@example.invalid',
        }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    </QueryClientProvider>,
  );
}
describe('Reviewed reply templates', () => {
  it('inserts template into editable draft without sending', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Reply template'), { target: { value: 'details' } });
    expect(screen.getByLabelText('Reply message')).toHaveValue(
      replyMacros.find((t) => t.id === 'details')?.body,
    );
    expect(screen.getByLabelText('Reply message')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled();
  });
  it('preserves existing body when a template would exceed server limit', () => {
    mount();
    const existing = 'x'.repeat(4990);
    fireEvent.change(screen.getByLabelText('Reply message'), { target: { value: existing } });
    expect(screen.getByRole('option', { name: 'Ask for details' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reply template'), { target: { value: 'details' } });
    expect(screen.getByLabelText('Reply message')).toHaveValue(existing);
  });
});
