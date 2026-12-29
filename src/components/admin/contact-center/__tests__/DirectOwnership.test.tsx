// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DirectOwnership } from '../DirectOwnership';
import type { ManagementInvitation } from '@/hooks/useContactCenter';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({}) }));
const account = { id: 'owner', email: 'owner@example.org', username: 'Marcus' };
const item = {
  doc_id: 'venue:pop',
  entity_id: 'pop',
  title: 'POP',
  email: account.email,
} as ManagementInvitation;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
  rpc.mockReset().mockResolvedValueOnce({ data: account }).mockResolvedValue({ data: 'claim-id' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DirectOwnership ticket="ticket" item={item} />
    </QueryClientProvider>,
  );
  click('Assign to account');
});
describe('Direct assignment', () => {
  it('prefills the ticket email and requires explicit confirmation', async () => {
    expect(screen.getByLabelText('Account email')).toHaveValue(account.email);
    click('Check account');
    await screen.findByText(account.email);
    expect(rpc).toHaveBeenCalledWith('contact_center_owner_account', { p_email: account.email });
    expect(rpc).toHaveBeenCalledTimes(1);
    click('Confirm assignment');
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('contact_center_assign_listing', {
        p_ticket: 'ticket',
        p_doc: item.doc_id,
        p_entity: item.entity_id,
        p_user: account.id,
        p_email: account.email,
      }),
    );
    expect(screen.getByText('Confirm assignment')).toBeDisabled();
  });
  it('warns on a different email and cancels without assignment', async () => {
    rpc.mockReset().mockResolvedValue({ data: { ...account, email: 'other@example.org' } });
    fireEvent.change(screen.getByLabelText('Account email'), {
      target: { value: 'other@example.org' },
    });
    click('Check account');
    expect(await screen.findByText(/differs from the ticket/)).toBeVisible();
    click('Cancel');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Confirm assignment')).toBeNull();
  });
  it('does not offer assignment for unverified accounts', async () => {
    rpc.mockReset().mockResolvedValue({ error: { message: 'No verified account.' } });
    click('Check account');
    expect(await screen.findByRole('alert')).toHaveTextContent('No verified account.');
    expect(screen.queryByText('Confirm assignment')).toBeNull();
  });
});
