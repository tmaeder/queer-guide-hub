/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
import { LocationStampPanel } from '../LocationStampPanel';

const group = (current: Record<string, unknown>) => ({
  current,
  stamp: null,
  changed: [] as string[],
});
const base = {
  fingerprint: 'fp-1',
  gated: false,
  merged: false,
  city: 'Berlin',
  country: 'DE',
  groups: {
    identity: group({ name: 'Bar', category: 'bar' }),
    place: group({ address: 'Main St 1', city_id: 'c-1' }),
    contact: {
      current: { phone: '+4930777', email: null },
      stamp: {
        verified_at: '2027-01-02T10:00:00Z',
        method: 'phone',
        note: null,
        source_url: null,
        verified_by: 'Kim',
      },
      changed: ['phone'],
    },
    status: group({ closure_status: 'open' }),
  },
};
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LocationStampPanel venueId="v-1" version="1" />
    </QueryClientProvider>,
  );

describe('LocationStampPanel', () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: base, error: null });
  });

  it('shows who checked what, empty fields and values changed since', async () => {
    show();
    expect(await screen.findByText(/Checked .* by Kim \(Phone call\)/)).toBeInTheDocument();
    expect(screen.getByText('changed since the check', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
    expect(screen.getByText('Berlin')).toBeInTheDocument();
  });

  it('needs a method and stamps the chosen groups with the values shown', async () => {
    show();
    const button = await screen.findByRole('button', { name: 'Basic data checked' });
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Open or closed' }));
    await userEvent.click(screen.getByRole('radio', { name: 'On site' }));
    await userEvent.type(screen.getByLabelText('Note (optional)'), ' Seen today ');
    await userEvent.click(button);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('save_location_stamp', {
        p_venue_id: 'v-1',
        p_groups: ['identity', 'place', 'contact'],
        p_fingerprint: 'fp-1',
        p_method: 'on_site',
        p_note: 'Seen today',
        p_source_url: null,
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('marked as checked');
  });

  it('reloads the values when they changed in between', async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === 'save_location_stamp'
        ? { data: null, error: { message: 'The location changed in the meantime.' } }
        : { data: base, error: null },
    );
    show();
    await userEvent.click(await screen.findByRole('radio', { name: 'Email' }));
    await userEvent.click(screen.getByRole('button', { name: 'Basic data checked' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed in the meantime');
    expect(rpc.mock.calls.filter(([fn]) => fn === 'get_location_stamp')).toHaveLength(2);
  });

  it('offers no note for high-risk locations', async () => {
    rpc.mockResolvedValue({ data: { ...base, gated: true }, error: null });
    show();
    await screen.findByRole('button', { name: 'Basic data checked' });
    expect(screen.queryByLabelText('Note (optional)')).not.toBeInTheDocument();
  });

  it('cannot stamp a merged location', async () => {
    rpc.mockResolvedValue({ data: { ...base, merged: true }, error: null });
    show();
    expect(await screen.findByText(/merged into another one/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Basic data checked' })).not.toBeInTheDocument();
  });
});
