import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  user: { id: 'member-1' } as { id: string } | null,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, value: string) => value }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: mocks.rpc }));
import { VenueStatusCheck } from '../VenueStatusCheck';

let mine: Record<string, unknown>;
let submitResult: Record<string, unknown>;
const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <VenueStatusCheck venueId="venue-1" />
    </QueryClientProvider>,
  );

beforeEach(() => {
  mocks.user = { id: 'member-1' };
  mine = { eligible: true, answer: null, note: null, link: null };
  submitResult = { ok: true };
  mocks.rpc.mockReset().mockImplementation(async (fn: string) => ({
    data: fn === 'get_my_venue_status_report' ? mine : submitResult,
    error: null,
  }));
});

describe('VenueStatusCheck', () => {
  it('asks nothing of signed-out visitors', () => {
    mocks.user = null;
    const { container } = mount();
    expect(container).toBeEmptyDOMElement();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('stays hidden where the question is not offered', async () => {
    mine = { eligible: false };
    const { container } = mount();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('sends the answer with note and link', async () => {
    mount();
    expect(await screen.findByRole('button', { name: 'Send answer' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Closed' }));
    fireEvent.change(screen.getByLabelText(/What did you see/), { target: { value: 'Empty ' } });
    fireEvent.change(screen.getByLabelText(/Link/), { target: { value: 'https://example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByRole('status')).toHaveTextContent('We will check it');
    expect(mocks.rpc).toHaveBeenCalledWith('submit_venue_status_report', {
      p_venue_id: 'venue-1',
      p_answer: 'closed',
      p_note: 'Empty',
      p_link: 'https://example.org',
    });
  });

  it('explains the daily limit and keeps the choice', async () => {
    submitResult = { ok: false, reason: 'rate_limited' };
    mount();
    fireEvent.click(await screen.findByRole('radio', { name: 'Open' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('10 places today');
    expect(screen.getByRole('radio', { name: 'Open' })).toBeChecked();
  });

  it('lets a member delete their answer', async () => {
    mine = { eligible: true, answer: 'open', note: null, link: null };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete answer' }));
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('withdraw_venue_status_report', {
        p_venue_id: 'venue-1',
      }),
    );
  });
});
